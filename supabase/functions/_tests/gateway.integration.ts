// End-to-end against `supabase start` + `supabase functions serve`.
// Run: see supabase/CLAUDE.md → "Edge Functions". Needs API_URL, ANON_KEY,
// SERVICE_ROLE_KEY (from `supabase status -o env`), PAYSTACK_SECRET_KEY and
// CRON_SECRET (from supabase/functions/.env). The functions must be served with
// WHATSAPP_API_URL pointing at this file's fake (host.docker.internal:54399) and
// GATEWAY_SECRET equal to the Vault secret `gateway_secret` (A5, R16), and with
// RESEND_API_URL pointing at the same fake for the send-auth-email hook.
// The Monvelo Step 3 test moves time and reads Monvelo tables as postgres through
// DB_URL (also from `supabase status -o env`): the money and offer sweeps, and the
// Monvelo tables, are granted to no service_role.
import { assert, assertEquals } from "jsr:@std/assert@1";
import { createClient } from "../_shared/core/deps-supabase.ts";
import postgres from "npm:postgres@3.4.5";

const API = Deno.env.get("API_URL")!;
const ANON = Deno.env.get("ANON_KEY")!;
const SERVICE = Deno.env.get("SERVICE_ROLE_KEY")!;
const PAYSTACK_SECRET = Deno.env.get("PAYSTACK_SECRET_KEY")!;
const CRON_SECRET = Deno.env.get("CRON_SECRET") ?? "";
const FN = `${API}/functions/v1`;

const admin = createClient(API, SERVICE, { auth: { persistSession: false } });
const run = crypto.randomUUID().slice(0, 8);
const ids = {
  tenant: crypto.randomUUID(),
  zone: crypto.randomUUID(),
  territory: crypto.randomUUID(),
  tm: crypto.randomUUID(),
  dsm: crypto.randomUUID(),
  dsa: crypto.randomUUID(),
  owner: crypto.randomUUID(),
  order: crypto.randomUUID(),
  partner: crypto.randomUUID(),
  terminal: crypto.randomUUID(),
  warehouse: crypto.randomUUID(),
  tfZone: crypto.randomUUID(),
  tfTerritory: crypto.randomUUID(),
  tfWarehouse: crypto.randomUUID(),
};
// the TEAFAIR tenant (seeded by a migration) takes every codeless web order
const TEAFAIR = "7eaf0000-0000-4000-8000-000000000001";
const TF_SKU = `IT-${run.toUpperCase()}`;
const phone = (n: number) => `234${String(Date.now()).slice(-7)}${n}`;

async function must<R extends { data: unknown; error: unknown }>(p: PromiseLike<R>): Promise<R["data"]> {
  const { data, error } = await p;
  if (error) throw error;
  return data;
}

async function createUser(n: number): Promise<{ id: string; email: string }> {
  const email = `it-${run}-${n}@teafair.test`;
  const { user } = await must(admin.auth.admin.createUser({
    email, password: "integration-pass-1", email_confirm: true,
    // audit H1: the phone comes from Supabase Auth's own column, confirmed by the Admin API
    phone: phone(n), phone_confirm: true,
    user_metadata: { full_name: `IT ${n}` },
  }));
  return { id: user!.id, email };
}

async function signIn(email: string): Promise<string> {
  const client = createClient(API, ANON, { auth: { persistSession: false } });
  const { session } = await must(client.auth.signInWithPassword({ email, password: "integration-pass-1" }));
  return session!.access_token;
}

const claimsOf = (jwt: string) =>
  JSON.parse(atob(jwt.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));

async function sign(body: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(PAYSTACK_SECRET), { name: "HMAC", hash: "SHA-512" }, false, ["sign"]);
  return Array.from(new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body))),
    (b) => b.toString(16).padStart(2, "0")).join("");
}

// a fake Paystack (Initialize, Verify, List Refunds, Fetch Subaccount, List
// Settlements, Settlement Transactions; shapes per the D1 plan's F1-F4) and a
// fake Turnstile, reached from the edge runtime via host.docker.internal:54399
const paystackLedger = new Map<string, Record<string, unknown>>();
const refundLedger: Array<Record<string, unknown>> = [];
const settlementLedger: Array<Record<string, unknown> & { transactions: Array<Record<string, unknown>> }> = [];
const initialized: Array<Record<string, unknown>> = [];
const SUBACCOUNT_ID = 55;
// a fake WhatsApp Cloud API (A5 §7): records template sends; the next
// `whatsappFailures` sends answer 500
const whatsappSends: Array<{ to: string; template: string; params: string[] }> = [];
let whatsappFailures = 0;
const page = (data: unknown[]) =>
  Response.json({ status: true, message: "Retrieved", data, meta: { total: data.length, perPage: 100, page: 1, pageCount: 1 } });
const notFound = (message: string) => Response.json({ status: false, message }, { status: 404 });
// fake Sentry ingest (SENTRY_DSN=http://public@host.docker.internal:54399/1): keeps raw envelopes
const sentryEnvelopes: string[] = [];
// fake Resend (RESEND_API_URL=http://host.docker.internal:54399): records each email
const resendEmails: Array<{ to: string[]; subject: string; html: string; text: string; idempotencyKey: string | null }> = [];
// INTEGRATION_FAKE_PORT moves it when Windows reserves 54399 (see supabase/CLAUDE.md);
// the functions env URLs must use the same port
const FAKE_PORT = Number(Deno.env.get("INTEGRATION_FAKE_PORT") ?? "54399");
const fakePaystack = Deno.serve({ hostname: "0.0.0.0", port: FAKE_PORT, onListen() {} }, async (req) => {
  const url = new URL(req.url);
  const path = url.pathname;
  if (path === "/api/1/envelope/" && req.method === "POST") {
    sentryEnvelopes.push(await req.text());
    return Response.json({ id: crypto.randomUUID().replaceAll("-", "") });
  }
  if (path === "/emails" && req.method === "POST") {
    resendEmails.push({ ...await req.json(), idempotencyKey: req.headers.get("idempotency-key") });
    return Response.json({ id: crypto.randomUUID() });
  }
  if (path === "/turnstile/v0/siteverify") {
    const form = await req.formData();
    return Response.json({ success: form.get("response") === "pass" });
  }
  const wa = path.match(/^\/v[0-9.]+\/[0-9]+\/messages$/);
  if (wa && req.method === "POST") {
    if (whatsappFailures > 0) {
      whatsappFailures--;
      return Response.json({ error: { code: 131000, message: "fake failure" } }, { status: 500 });
    }
    const sent = await req.json() as { to: string; template: { name: string; components: Array<{ type: string; parameters: Array<{ text: string }> }> } };
    whatsappSends.push({
      to: sent.to, template: sent.template.name,
      params: sent.template.components.find((c) => c.type === "body")!.parameters.map((p) => p.text),
    });
    return Response.json({ messages: [{ id: `wamid.${whatsappSends.length}` }] });
  }
  if (path === "/transaction/initialize") {
    const body = await req.json() as Record<string, unknown>;
    initialized.push(body);
    const ref = String(body.reference);
    return Response.json({ status: true, data: { authorization_url: `https://checkout.paystack.test/${ref}`, access_code: `ac_${ref}`, reference: ref } });
  }
  if (path.startsWith("/transaction/verify/")) {
    const data = paystackLedger.get(decodeURIComponent(path.slice("/transaction/verify/".length)));
    return data
      ? Response.json({ status: true, message: "Verification successful", data })
      : Response.json({ status: false, message: "Transaction reference not found" }, { status: 400 });
  }
  if (path === "/refund") {
    const reference = url.searchParams.get("reference");
    return page(refundLedger.filter((r) => reference === null || r.transaction_reference === reference));
  }
  if (path.startsWith("/subaccount/")) {
    return decodeURIComponent(path.slice("/subaccount/".length)) === "ACCT_it01"
      ? Response.json({ status: true, message: "Subaccount retrieved", data: { id: SUBACCOUNT_ID, subaccount_code: "ACCT_it01" } })
      : notFound("Subaccount not found");
  }
  if (path === "/settlement") {
    const mine = url.searchParams.get("subaccount") === String(SUBACCOUNT_ID) && url.searchParams.get("status") === "success";
    return page(mine ? settlementLedger.map(({ transactions: _, ...s }) => s) : []);
  }
  const txs = path.match(/^\/settlement\/([^/]+)\/transactions$/);
  if (txs) {
    const settlement = settlementLedger.find((s) => String(s.id) === decodeURIComponent(txs[1]));
    return settlement ? page(settlement.transactions) : notFound("Settlement not found");
  }
  if (path === "/bank/resolve") {
    const number = url.searchParams.get("account_number");
    return number === "0000000000"
      ? Response.json({ status: false, message: "Could not resolve account name. Check parameters or try again." }, { status: 422 })
      : Response.json({ status: true, message: "Account number resolved", data: { account_number: number, account_name: "ADA OBI STORES", bank_id: 9 } });
  }
  return notFound(`fake Paystack has no ${req.method} ${path}`);
});

// a Verify (F1) record: unsplit unless the subaccount's share is given
let txId = 4_000_000_000 + Math.floor(Math.random() * 1_000_000_000);
function verified(reference: string, amountMinor: number, shareMinor?: number): Record<string, unknown> {
  return {
    id: txId++, status: "success", reference, amount: amountMinor, currency: "NGN", paid_at: new Date().toISOString(),
    subaccount: shareMinor === undefined ? {} : { id: SUBACCOUNT_ID, subaccount_code: "ACCT_it01" },
    fees_split: shareMinor === undefined ? null : {
      paystack: 9370, integration: amountMinor - shareMinor - 9370, subaccount: shareMinor,
      params: { bearer: "account", transaction_charge: String(amountMinor - shareMinor), percentage_charge: "0" },
    },
  };
}

async function deliver(payload: unknown, signature?: string): Promise<{ status: number; body: Record<string, unknown> }> {
  const body = JSON.stringify(payload);
  const res = await fetch(`${FN}/process-payment`, {
    method: "POST", body, headers: { "x-paystack-signature": signature ?? await sign(body) },
  });
  return { status: res.status, body: await res.json() };
}

const cron = (fn: string, body: unknown, secret = CRON_SECRET) =>
  fetch(`${FN}/${fn}`, {
    method: "POST", headers: { "content-type": "application/json", "x-cron-secret": secret }, body: JSON.stringify(body),
  });

let users: Record<"tm" | "dsm" | "dsa" | "owner" | "agent" | "tfTm" | "tfWm" | "tfDsm" | "tfDsa" | "tfZsm", { id: string; email: string }>;
let IKEJA: string;
// the test tenant's CSM and ZSM (fixtures), and the shop the consent test enrols (A6 Step 2 reuses them)
let reps: { csm: { id: string; email: string }; zsm: { id: string; email: string } };
let consented: { zsa: { id: string; email: string }; area: string; shop: string } | undefined;
// the financing the Step 2 test leaves CLAIMED, and its lender (A6 Step 3 continues it)
let claimedMv: {
  financingId: string; reference: string; orderId: string; principal: number; agentId: string;
  member: { id: string; email: string }; settlementName: string;
} | undefined;

// A6 18.4: a platform administrator switches Lagos on; a brand then opts in to it,
// citing a DISTRIBUTION decision (filed by its CSM, approved by its ZSM, hard copy attached)
async function switchOnLagos(csmTenants: Array<{ tenant: string; csm: { id: string; email: string }; zsm: { id: string; email: string } }>) {
  const platform = await createUser(71);
  await must(admin.from("profiles").update({ platform_role: "PLATFORM_SUPER_ADMIN" }).eq("id", platform.id));
  const root = await asUser(platform.email);
  await must(root.db.rpc("set_state_operational", {
    p_idempotency_key: crypto.randomUUID(), p_state_code: "LA", p_app_enabled: true, p_web_enabled: true, p_reason: "integration run",
  }));
  for (const { csm, zsm } of csmTenants) {
    const decision = await citableDecision(csm, zsm, "DISTRIBUTION", "Distribute in Lagos");
    const c = await asUser(csm.email);
    await must(c.db.rpc("set_tenant_operational_state", {
      p_idempotency_key: crypto.randomUUID(), p_state_code: "LA", p_app_enabled: true, p_web_enabled: true, p_decision_id: decision,
    }));
  }
}

// A6 16.4: a decision is citable once its report is filed (CSM), approved (ZSM)
// and its signed hard copy attached; returns the decision's id
async function citableDecision(csm: { email: string }, zsm: { email: string }, subject: string, text: string): Promise<string> {
  const c = await asUser(csm.email);
  const z = await asUser(zsm.email);
  const filed = await must(c.db.rpc("file_contact_report", {
    p_idempotency_key: crypto.randomUUID(),
    p_report: {
      met_at: new Date(Date.now() - 3600_000).toISOString(), channel: "MEETING",
      attendees: [{ name: "Ada", side: "TEAFAIR" }], summary: `Agreed: ${text}.`,
      decisions: [{ subject, text }],
      recipients: [{ name: "Chidi", channel: "WHATSAPP", address: "+2348031112222" }],
    },
  })) as { report_id: string };
  await must(z.db.rpc("review_contact_report", { p_idempotency_key: crypto.randomUUID(), p_report_id: filed.report_id, p_outcome: "APPROVED" }));
  const slot = await must(c.db.rpc("request_contact_report_hard_copy", {
    p_idempotency_key: crypto.randomUUID(), p_report_id: filed.report_id, p_mime_type: "application/pdf", p_size_bytes: 1000,
  })) as { storage_path: string; hard_copy_id: string };
  const up = await admin.storage.from("contact-reports").upload(slot.storage_path, new Uint8Array(1000).fill(7), { contentType: "application/pdf" });
  if (up.error) throw up.error;
  await must(c.db.rpc("attach_contact_report_hard_copy", { p_idempotency_key: crypto.randomUUID(), p_hard_copy_id: slot.hard_copy_id }));
  const [decision] = (await must(c.db.from("contact_report_decisions").select("id").eq("report_id", filed.report_id))) as Array<{ id: string }>;
  return decision.id;
}

Deno.test({
  name: "fixtures",
  sanitizeOps: false,
  sanitizeResources: false,
  fn: async () => {
    users = {
      tm: await createUser(1), dsm: await createUser(2), dsa: await createUser(3),
      owner: await createUser(4), agent: await createUser(5), tfTm: await createUser(6),
      tfWm: await createUser(7), tfDsm: await createUser(8), tfDsa: await createUser(9), tfZsm: await createUser(10),
    };
    const itCsm = await createUser(72);
    const itZsm = await createUser(73);
    reps = { csm: itCsm, zsm: itZsm };
    const tfCsm = await createUser(74);
    const [lga] = (await must(admin.from("ng_lgas").select("id").eq("state_code", "LA").eq("name", "Ikeja"))) ?? [];
    IKEJA = lga.id;
    await must(admin.from("tenants").insert({ id: ids.tenant, name: `IT ${run}`, code: `IT_${run.toUpperCase().replace(/[^A-Z0-9]/g, "")}`.slice(0, 16) }));
    // A6 15.5: the tenant rate drives every POS-link split (0 by default); set it once so no test is order-dependent
    await must(admin.from("tenant_settings").upsert({ tenant_id: ids.tenant, web_agent_commission_bps: 150 }));
    await must(admin.from("zones").insert({ id: ids.zone, tenant_id: ids.tenant, zone_name: "Lagos", state_code: "LA" }));
    await must(admin.from("territories").insert({ id: ids.territory, tenant_id: ids.tenant, zone_id: ids.zone, territory_name: "Ikeja" }));
    await must(admin.from("tenant_users").insert([
      { id: ids.tm, tenant_id: ids.tenant, profile_id: users.tm.id, role: "TM", territory_id: ids.territory, status: "ACTIVE", is_primary: true },
    ]));
    await must(admin.from("tenant_users").insert([
      { id: ids.dsm, tenant_id: ids.tenant, profile_id: users.dsm.id, role: "DSM", territory_id: ids.territory, reports_to_id: ids.tm, status: "ACTIVE", is_primary: true },
    ]));
    await must(admin.from("tenant_users").insert([
      { id: ids.dsa, tenant_id: ids.tenant, profile_id: users.dsa.id, role: "DSA", territory_id: ids.territory, reports_to_id: ids.dsm, status: "ACTIVE", is_primary: true },
      { id: ids.owner, tenant_id: ids.tenant, profile_id: users.owner.id, role: "RETAIL_SHOP_OWNER", status: "ACTIVE", is_primary: true },
    ]));
    await must(admin.from("orders").insert({ id: ids.order, tenant_id: ids.tenant, channel: "FIELD_SALES", teafair_agent_id: users.dsa.id, total_amount: 2500 }));
    await must(admin.from("tenant_users").insert([
      { tenant_id: ids.tenant, profile_id: users.agent.id, role: "POS_AGENT", territory_id: ids.territory, status: "ACTIVE", is_primary: true },
    ]));
    await must(admin.from("territories").update({ tm_id: users.tm.id }).eq("id", ids.territory));
    await must(admin.from("web_pos_partners").insert({
      id: ids.partner, tenant_id: ids.tenant, business_name: `IT Moniepoint ${run}`, pos_network: "MONIEPOINT",
      contact_phone: `+${phone(5)}`, paystack_subaccount_code: "ACCT_it01",
      status: "ACTIVE", approved_by: users.tm.id, approved_at: new Date().toISOString(),
    }));
    await must(admin.from("web_pos_venues").insert({
      id: ids.terminal, tenant_id: ids.tenant, partner_id: ids.partner, agent_id: users.agent.id,
      network_terminal_id: `IT-${run}`, territory_id: ids.territory,
    }));
    await must(admin.from("central_products").insert([
      { tenant_id: ids.tenant, sku_code: "MILO-400", product_name: "Milo 400g", brand: "Milo", category: "Beverages", unit_price: 2500, wholesale_price: 2000, nafdac_number: "A1-0001" },
      { tenant_id: ids.tenant, sku_code: "MAGGI-12", product_name: "Maggi 12 cubes", brand: "Maggi", category: "Seasoning", unit_price: 1200, wholesale_price: 1000, nafdac_number: "A1-0004" },
    ]));

    // D1 routing: the territory ships web orders from its own regional warehouse
    await must(admin.from("warehouses").insert({ id: ids.warehouse, tenant_id: ids.tenant, name: `IT Ikeja ${run}`, kind: "REGIONAL", territory_id: ids.territory }));
    await must(admin.from("territories").update({ web_fulfilment_warehouse_id: ids.warehouse }).eq("id", ids.territory));
    await must(admin.from("territory_coverage").insert({ tenant_id: ids.tenant, state_code: "LA", lga_id: IKEJA, territory_id: ids.territory }));

    // codeless orders go to TEAFAIR: a per-run territory with an ACTIVE TM and a
    // regional warehouse, a per-run product, and the Ikeja coverage (upserted:
    // the local database keeps it between runs, and it is unique per LGA)
    // A6 17: zones are states, one per state per tenant; the local database keeps
    // TEAFAIR's zones between runs, so take a state TEAFAIR has no zone in yet
    const tfTaken = new Set(((await must(admin.from("zones").select("state_code").eq("tenant_id", TEAFAIR))) as Array<{ state_code: string }>).map((z) => z.state_code));
    const tfState = ((await must(admin.from("ng_states").select("code, name").order("code"))) as Array<{ code: string; name: string }>)
      .find((st) => !tfTaken.has(st.code));
    if (!tfState) throw new Error("TEAFAIR has a zone in every state: reset the local database");
    await must(admin.from("zones").insert({ id: ids.tfZone, tenant_id: TEAFAIR, zone_name: tfState.name, state_code: tfState.code }));
    await must(admin.from("territories").insert({ id: ids.tfTerritory, tenant_id: TEAFAIR, zone_id: ids.tfZone, territory_name: `IT Ikeja ${run}` }));
    await must(admin.from("tenant_users").insert({
      tenant_id: TEAFAIR, profile_id: users.tfTm.id, role: "TM", territory_id: ids.tfTerritory, status: "ACTIVE", is_primary: true,
    }));
    await must(admin.from("warehouses").insert({ id: ids.tfWarehouse, tenant_id: TEAFAIR, name: `IT Ikeja ${run}`, kind: "REGIONAL", territory_id: ids.tfTerritory, manager_id: users.tfWm.id }));
    // A5 fulfilment staff: a warehouse manager (a member who manages the warehouse),
    // a DSM and DSA of the territory, and a tenant-wide ZSM
    const [tfTmRow] = (await must(admin.from("tenant_users").select("id").eq("tenant_id", TEAFAIR).eq("profile_id", users.tfTm.id))) ?? [];
    const [tfDsmRow] = (await must(admin.from("tenant_users").insert(
      { tenant_id: TEAFAIR, profile_id: users.tfDsm.id, role: "DSM", territory_id: ids.tfTerritory, reports_to_id: tfTmRow.id, status: "ACTIVE", is_primary: true },
    ).select("id"))) ?? [];
    await must(admin.from("tenant_users").insert([
      { tenant_id: TEAFAIR, profile_id: users.tfDsa.id, role: "DSA", territory_id: ids.tfTerritory, reports_to_id: tfDsmRow.id, status: "ACTIVE", is_primary: true },
      { tenant_id: TEAFAIR, profile_id: users.tfWm.id, role: "ASM", territory_id: ids.tfTerritory, reports_to_id: tfTmRow.id, status: "ACTIVE", is_primary: true },
      { tenant_id: TEAFAIR, profile_id: users.tfZsm.id, role: "ZSM", status: "ACTIVE", is_primary: true },
    ]));
    // A6 17: a ZSM's coverage is zones.zsm_id, not a zone on the membership
    await must(admin.from("zones").update({ zsm_id: users.tfZsm.id }).eq("id", ids.tfZone));
    await must(admin.from("territories").update({ tm_id: users.tfTm.id, web_fulfilment_warehouse_id: ids.tfWarehouse }).eq("id", ids.tfTerritory));
    await must(admin.from("central_products").insert({
      tenant_id: TEAFAIR, sku_code: TF_SKU, product_name: `IT Tea ${run}`, brand: "Teafair", category: "Beverages", unit_price: 1500, wholesale_price: 1200, nafdac_number: "A1-0007",
    }));
    // A6 Task 6b: placing an order reserves stock in its fulfilment warehouse
    await must(admin.from("inventory_batches").insert([
      { tenant_id: ids.tenant, warehouse_id: ids.warehouse, sku_code: "MILO-400", batch_number: `IT-${run}`, quantity: 1000 },
      { tenant_id: ids.tenant, warehouse_id: ids.warehouse, sku_code: "MAGGI-12", batch_number: `IT-${run}`, quantity: 1000 },
      { tenant_id: TEAFAIR, warehouse_id: ids.tfWarehouse, sku_code: TF_SKU, batch_number: `IT-${run}`, quantity: 1000 },
    ]));
    await must(admin.from("territory_coverage").upsert(
      { tenant_id: TEAFAIR, state_code: "LA", lga_id: IKEJA, territory_id: ids.tfTerritory },
      { onConflict: "tenant_id,state_code,lga_id" },
    ));
    // A6 18.4: Lagos on, and both brands opted in
    await must(admin.from("tenant_users").insert([
      { tenant_id: ids.tenant, profile_id: itCsm.id, role: "CLIENT_SERVICE_MANAGER", status: "ACTIVE", is_primary: true },
      { tenant_id: ids.tenant, profile_id: itZsm.id, role: "ZSM", status: "ACTIVE", is_primary: true },
      { tenant_id: TEAFAIR, profile_id: tfCsm.id, role: "CLIENT_SERVICE_MANAGER", status: "ACTIVE", is_primary: true },
    ]));
    await switchOnLagos([
      { tenant: ids.tenant, csm: itCsm, zsm: itZsm },
      { tenant: TEAFAIR, csm: tfCsm, zsm: users.tfZsm },
    ]);
  },
});

Deno.test({
  name: "auth-verify-claims: a signed-in DSA's token carries the tenant claims",
  sanitizeOps: false,
  sanitizeResources: false,
  fn: async () => {
    const app = claimsOf(await signIn(users.dsa.email)).app_metadata;
    assertEquals([app.active_tenant_id, app.tenant_role], [ids.tenant, "DSA"]);
    assertEquals(app.tenant_ids, [ids.tenant]);
  },
});

Deno.test({
  name: "otp-issue: no JWT is 401",
  sanitizeOps: false,
  sanitizeResources: false,
  fn: async () => {
    const res = await fetch(`${FN}/otp-issue`, { method: "POST", body: "{}" });
    assertEquals(res.status, 401);
    await res.body?.cancel();
  },
});

Deno.test({
  name: "otp-issue → otp-verify: issue, then a wrong code counts",
  sanitizeOps: false,
  sanitizeResources: false,
  fn: async () => {
    const jwt = await signIn(users.dsa.email);
    const post = (fn: string, body: unknown) =>
      fetch(`${FN}/${fn}`, { method: "POST", headers: { Authorization: `Bearer ${jwt}` }, body: JSON.stringify(body) });

    const issued = await post("otp-issue", {
      idempotency_key: crypto.randomUUID(), subject_id: users.owner.id, purpose: "POS_SETTLEMENT",
      tenant_id: crypto.randomUUID(), // must be ignored
    });
    const issuedBody = await issued.json();
    assertEquals(issued.status, 200, JSON.stringify(issuedBody));
    assertEquals(issuedBody.sms_sent, true);

    assert(!/"code"/.test(JSON.stringify(issuedBody)), "the code never reaches the agent");

    // audit H2: the database drew the code; the owner received it on WhatsApp
    const owner = await must(admin.from("profiles").select("phone_number").eq("id", users.owner.id).single()) as { phone_number: string };
    const sent = whatsappSends.filter((w) => w.to === owner.phone_number.slice(1) && w.template === "teafair_otp").at(-1);
    assert(sent, "the shop owner got the code");
    const code = sent.params[0];
    assert(/^[0-9]{6}$/.test(code), code);

    const wrongCode = code === "000000" ? "111111" : "000000";
    const wrong = await post("otp-verify", { idempotency_key: crypto.randomUUID(), challenge_id: issuedBody.challenge_id, code: wrongCode });
    const wrongBody = await wrong.json();
    assertEquals([wrong.status, wrongBody.error.code, wrongBody.error.details.attempts_left], [422, "OTP_INVALID", 4]);

    const right = await post("otp-verify", { idempotency_key: crypto.randomUUID(), challenge_id: issuedBody.challenge_id, code });
    const rightBody = await right.json();
    assertEquals([right.status, rightBody.verified], [200, true], JSON.stringify(rightBody));

    // and the DSA cannot skip the gateway to choose a code of their own
    const direct = await fetch(`${API}/rest/v1/rpc/issue_otp`, {
      method: "POST",
      headers: { apikey: ANON, Authorization: `Bearer ${jwt}`, "content-type": "application/json" },
      body: JSON.stringify({ p_idempotency_key: crypto.randomUUID(), p_subject_id: users.owner.id, p_purpose: "PICKUP_CONFIRM", p_gateway_proof: "123456" }),
    });
    const directBody = await direct.json();
    assertEquals([direct.status, directBody.code], [403, "42501"], JSON.stringify(directBody));
  },
});

Deno.test({
  name: "process-payment: bad signature 401, stale 200 + audit, fresh settles once",
  sanitizeOps: false,
  sanitizeResources: false,
  fn: async () => {
    const reference = `it_${run}`;
    await must(admin.from("payments").insert({
      tenant_id: ids.tenant, order_id: ids.order, teafair_agent_id: users.dsa.id,
      amount: 2500, payment_status: "INITIATED", paystack_reference: reference,
    }));

    const forged = await deliver({ event: "charge.success", data: { reference } }, "00");
    assertEquals(forged.status, 401);

    const stale = await deliver({ event: "charge.success", data: { reference, paid_at: new Date(Date.now() - 3_600_000).toISOString() } });
    assertEquals([stale.status, stale.body.outcome], [200, "stale"]);
    const audit = await must(admin.from("audit_logs").select("operation").eq("operation", "WEBHOOK_STALE").eq("tenant_id", ids.tenant));
    assertEquals(audit?.length, 1);

    paystackLedger.set(reference, verified(reference, 250000));
    const payload = { event: "charge.success", data: { reference, amount: 1, paid_at: new Date().toISOString() } };
    const first = await deliver(payload);
    assertEquals([first.status, first.body.outcome], [200, "updated"], JSON.stringify(first.body));
    const again = await deliver(payload);
    assertEquals(again.body.outcome, "updated");

    const [payment] = (await must(admin.from("payments").select("payment_status").eq("paystack_reference", reference))) ?? [];
    assertEquals(payment.payment_status, "SUCCESS");
    const settled = await must(admin.from("audit_logs").select("id").eq("operation", "settle_paystack_payment").eq("tenant_id", ids.tenant));
    assert(settled?.length === 1, "a redelivery settles nothing twice");
  },
});

const CODE = `IT-${run.toUpperCase()}`;
const WEB = "http://localhost:3000";

Deno.test({
  name: "upsert_web_referral_code: a TM issues a 10% code through PostgREST",
  sanitizeOps: false,
  sanitizeResources: false,
  fn: async () => {
    const jwt = await signIn(users.tm.email);
    const tm = createClient(API, ANON, { auth: { persistSession: false }, global: { headers: { Authorization: `Bearer ${jwt}` } } });
    const result = await must(tm.rpc("upsert_web_referral_code", {
      p_idempotency_key: crypto.randomUUID(), p_code: CODE, p_agent_id: users.agent.id, p_venue_id: ids.terminal,
      p_discount_type: null, p_discount_value: null, p_max_redemptions: null, p_expires_at: null, p_is_active: true,
    })) as { code: string };
    assertEquals(result.code, CODE);
  },
});

Deno.test({
  name: "storefront-catalogue: products for the code, cacheable, no agent id",
  sanitizeOps: false,
  sanitizeResources: false,
  fn: async () => {
    const res = await fetch(`${FN}/storefront-catalogue?code=${CODE.toLowerCase()}`, { headers: { Origin: WEB } });
    const text = await res.text();
    assertEquals(res.status, 200, text);
    // the local Kong gateway runs its own CORS plugin on /functions/v1 and answers "*";
    // the function's own allowlist is covered by the unit tests
    assert([WEB, "*"].includes(res.headers.get("access-control-allow-origin") ?? ""));
    assertEquals(res.headers.get("cache-control"), "public, max-age=60, s-maxage=300");
    assertEquals(JSON.parse(text).products.length, 2);
    assert(!text.includes(users.agent.id), "the agent's id never reaches the storefront");
  },
});

// A5 §3: a checkout carries consent (policy tag + acceptance) and a single-use
// WhatsApp verification token for the buyer's number. Each call verifies the
// phone through the fake WhatsApp; a retry with the same idempotency key reuses
// its token. Each verification comes from its own address (cf-connecting-ip), so
// the 10-per-IP-per-hour start limit never bites between runs.
const tokenByKey = new Map<string, string>();
let policyTag: string | undefined;

async function activePolicyTag(): Promise<string> {
  if (!policyTag) {
    const res = await fetch(`${FN}/storefront-refund-policy`, { headers: { Origin: WEB } });
    const policy = await res.json();
    assertEquals(res.status, 200, JSON.stringify(policy));
    policyTag = policy.version_tag as string;
  }
  return policyTag;
}

async function verifyPhone(phoneNumber: string): Promise<string> {
  const ip = `10.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}.${1 + Math.floor(Math.random() * 250)}`;
  const started = await fetch(`${FN}/checkout-phone-verify-start`, {
    method: "POST", headers: { Origin: WEB, "content-type": "application/json", "cf-connecting-ip": ip },
    body: JSON.stringify({ turnstile_token: "pass", phone: phoneNumber }),
  });
  const start = await started.json();
  assertEquals(started.status, 200, JSON.stringify(start));
  const sent = [...whatsappSends].reverse().find((m) => m.template === "teafair_otp" && m.to === phoneNumber.replace(/^\+/, ""));
  assert(sent, "the code arrives over the fake WhatsApp");
  const confirmed = await fetch(`${FN}/checkout-phone-verify-confirm`, {
    method: "POST", headers: { Origin: WEB, "content-type": "application/json" },
    body: JSON.stringify({ verification_id: start.verification_id, code: sent.params[0] }),
  });
  const confirm = await confirmed.json();
  assertEquals(confirmed.status, 200, JSON.stringify(confirm));
  return confirm.verification_token as string;
}

async function checkout(body: Record<string, unknown>) {
  const key = String(body.idempotency_key);
  if (!tokenByKey.has(key)) {
    tokenByKey.set(key, await verifyPhone((body.customer as { phone: string }).phone));
  }
  return fetch(`${FN}/web-checkout`, {
    method: "POST", headers: { Origin: WEB, "content-type": "application/json" },
    body: JSON.stringify({
      accept_refund_policy: true, policy_version_tag: await activePolicyTag(),
      phone_verification_token: tokenByKey.get(key), ...body,
    }),
  });
}

// a distinct buyer phone per order keeps clear of the 5-unpaid-orders-per-phone limit
let buyer = 0;
const webOrder = (over: Record<string, unknown> = {}) => ({
  idempotency_key: crypto.randomUUID(),
  code: CODE,
  lga_id: IKEJA,
  items: [{ sku_code: "MILO-400", qty: 2 }, { sku_code: "MAGGI-12", qty: 1 }],
  // a real Nigerian mobile shape (234 + [789][01] + 8 digits), as normalizePhone requires
  customer: { name: "Ada Obi", phone: `+23480${String(Date.now()).slice(-6)}${buyer++ % 10}7`, delivery_address: "5 Opebi Road, Ikeja" },
  utm: { source: "whatsapp" },
  payment_route: "PAYSTACK_WEB",
  turnstile_token: "pass",
  ...over,
});

Deno.test({
  name: "web-checkout: a failed bot check is 403",
  sanitizeOps: false,
  sanitizeResources: false,
  fn: async () => {
    const res = await checkout(webOrder({ turnstile_token: "fail" }));
    assertEquals([res.status, (await res.json()).error.code], [403, "BOT_CHECK_FAILED"]);
  },
});

Deno.test({
  name: "web-checkout: Paystack route initialises with the split and records an INITIATED payment",
  sanitizeOps: false,
  sanitizeResources: false,
  fn: async () => {
    const body = webOrder();
    const res = await checkout(body);
    const placed = await res.json();
    assertEquals(res.status, 200, JSON.stringify(placed));
    assert(/^TF-[0-9A-HJKMNP-TV-Z]{6}$/.test(placed.public_reference));
    assertEquals(placed.authorization_url, `https://checkout.paystack.test/${placed.paystack_reference}`);

    const init = initialized.find((i) => i.reference === placed.paystack_reference)!;
    assertEquals([init.amount, init.subaccount, init.transaction_charge], [620000, "ACCT_it01", 620000 - 9300]);

    const [payment] = (await must(admin.from("payments").select("payment_status, amount, split_subaccount_code, split_amount").eq("paystack_reference", placed.paystack_reference))) ?? [];
    assertEquals([payment.payment_status, Number(payment.amount), payment.split_subaccount_code, Number(payment.split_amount)],
      ["INITIATED", 6200, "ACCT_it01", 93]);

    // a retry with the same key gets the same order and URL back
    const again = await (await checkout(body)).json();
    assertEquals([again.order_id, again.authorization_url], [placed.order_id, placed.authorization_url]);
  },
});

Deno.test({
  name: "web-checkout: pay-at-agent route returns a public reference and no payment",
  sanitizeOps: false,
  sanitizeResources: false,
  fn: async () => {
    const res = await checkout(webOrder({ payment_route: "POS_AGENT" }));
    const placed = await res.json();
    assertEquals(res.status, 200, JSON.stringify(placed));
    assertEquals(placed.authorization_url, null);
    const [order] = (await must(admin.from("orders").select("attributed_venue_id, teafair_agent_id, payment_route, territory_id, fulfilment_warehouse_id").eq("id", placed.order_id))) ?? [];
    assertEquals([order.attributed_venue_id, order.teafair_agent_id, order.payment_route, order.territory_id, order.fulfilment_warehouse_id],
      [ids.terminal, users.tm.id, "POS_AGENT", ids.territory, ids.warehouse]);
    const payments = await must(admin.from("payments").select("id").eq("order_id", placed.order_id));
    assertEquals(payments?.length, 0);
  },
});

const codeless = (over: Record<string, unknown> = {}) =>
  webOrder({ code: undefined, items: [{ sku_code: TF_SKU, qty: 2 }], ...over });

async function place(body: Record<string, unknown>): Promise<Record<string, string | number | null>> {
  const res = await checkout(body);
  const placed = await res.json();
  assertEquals(res.status, 200, JSON.stringify(placed));
  return placed;
}

async function orderOf(id: unknown): Promise<{ status: string }> {
  const [order] = (await must(admin.from("orders").select("status").eq("id", id))) ?? [];
  return order;
}

async function paymentOf(reference: unknown): Promise<{ id: string; payment_status: string }> {
  const [payment] = (await must(admin.from("payments").select("id, payment_status").eq("paystack_reference", reference))) ?? [];
  return payment;
}

const orderStatus = (body: unknown) =>
  fetch(`${FN}/web-order-status`, { method: "POST", headers: { Origin: WEB, "content-type": "application/json" }, body: JSON.stringify(body) });

Deno.test({
  name: "codeless checkout → charge.success → PAID → status read",
  sanitizeOps: false,
  sanitizeResources: false,
  fn: async () => {
    const locations = await fetch(`${FN}/storefront-locations`, { headers: { Origin: WEB } });
    const located = await locations.json();
    assertEquals(locations.status, 200, JSON.stringify(located));
    const lagos = (located.states as Array<{ code: string; lgas: Array<{ id: string; deliverable: boolean }> }>).find((s) => s.code === "LA")!;
    assert(lagos.lgas.find((l) => l.id === IKEJA)!.deliverable, "codeless Ikeja is deliverable");

    const placed = await place(codeless());
    const [order] = (await must(admin.from("orders").select("tenant_id, territory_id, fulfilment_warehouse_id, teafair_agent_id, delivery_lga_id").eq("id", placed.order_id))) ?? [];
    assertEquals([order.tenant_id, order.territory_id, order.fulfilment_warehouse_id, order.teafair_agent_id, order.delivery_lga_id],
      [TEAFAIR, ids.tfTerritory, ids.tfWarehouse, users.tfTm.id, IKEJA]);
    const init = initialized.find((i) => i.reference === placed.paystack_reference)!;
    assertEquals([init.amount, init.subaccount], [375000, undefined], "a codeless order has no split");

    const reference = String(placed.paystack_reference);
    paystackLedger.set(reference, verified(reference, 375000));
    const settled = await deliver({ event: "charge.success", data: { reference, paid_at: new Date().toISOString() } });
    assertEquals([settled.status, settled.body.outcome], [200, "updated"], JSON.stringify(settled.body));
    assertEquals((await orderOf(placed.order_id)).status, "PAID");

    const status = await orderStatus({ public_reference: placed.public_reference, paystack_reference: reference });
    const read = await status.json();
    assertEquals(status.status, 200, JSON.stringify(read));
    assertEquals([read.order_status, read.payment_status, Number(read.total)], ["PAID", "SUCCESS", 3750]);

    const wrong = await orderStatus({ public_reference: placed.public_reference, paystack_reference: `TFW-${crypto.randomUUID()}` });
    assertEquals([wrong.status, (await wrong.json()).error.code], [404, "NOT_FOUND"]);
  },
});

Deno.test({
  name: "terminal checkout → SPLIT → release → SETTLED",
  sanitizeOps: false,
  sanitizeResources: false,
  fn: async () => {
    const placed = await place(webOrder());
    const reference = String(placed.paystack_reference);
    // 6200.00 at 150 bps: the partner's share is 93.00
    const charge = verified(reference, 620000, 9300);
    paystackLedger.set(reference, charge);
    const settled = await deliver({ event: "charge.success", data: { reference, paid_at: new Date().toISOString() } });
    assertEquals([settled.status, settled.body.outcome], [200, "updated"], JSON.stringify(settled.body));

    const payment = await paymentOf(reference);
    const [commission] = (await must(admin.from("web_commissions").select("id, status, amount").eq("payment_id", payment.id))) ?? [];
    assertEquals([commission.status, Number(commission.amount)], ["SPLIT", 93]);
    // the release reads only SPLIT rows older than 24 h
    await must(admin.from("web_commissions").update({ created_at: new Date(Date.now() - 25 * 3_600_000).toISOString() }).eq("id", commission.id));

    const settlementId = 7_000_000 + Math.floor(Math.random() * 1_000_000);
    settlementLedger.push({
      id: settlementId, status: "success", currency: "NGN", total_amount: 9300, settlement_date: new Date().toISOString(),
      transactions: [{ id: charge.id, reference, amount: 620000, subaccount: { subaccount_code: "ACCT_it01" }, fees_split: charge.fees_split }],
    });
    const res = await cron("web-commission-release", {});
    const counts = await res.json();
    assertEquals(res.status, 200, JSON.stringify(counts));
    assert((counts.outcomes.settled ?? 0) >= 1, JSON.stringify(counts));

    const [after] = (await must(admin.from("web_commissions").select("status, paystack_settlement_id, settled_at").eq("id", commission.id))) ?? [];
    assertEquals([after.status, after.paystack_settlement_id], ["SETTLED", String(settlementId)]);
    assert(after.settled_at);
  },
});

Deno.test({
  name: "a dropped webhook is recovered by the sweep",
  sanitizeOps: false,
  sanitizeResources: false,
  fn: async () => {
    const placed = await place(codeless());
    const reference = String(placed.paystack_reference);
    // the sweep goes oldest first, 50 at a time. Each run dates its payment
    // further back than the last, so leftovers from earlier runs never crowd it out.
    const createdAt = new Date(Date.UTC(2000, 0, 1) - Math.floor(Date.now() / 1000) * 1000).toISOString();
    await must(admin.from("payments").update({ created_at: createdAt }).eq("paystack_reference", reference));
    paystackLedger.set(reference, verified(reference, 375000));

    const res = await cron("reconcile-funds", { mode: "sweep" });
    const counts = await res.json();
    assertEquals(res.status, 200, JSON.stringify(counts));
    assertEquals([(await paymentOf(reference)).payment_status, (await orderOf(placed.order_id)).status], ["SUCCESS", "PAID"], JSON.stringify(counts));
  },
});

Deno.test({
  name: "refund.processed → REFUNDED",
  sanitizeOps: false,
  sanitizeResources: false,
  fn: async () => {
    const placed = await place(codeless());
    const reference = String(placed.paystack_reference);
    const charge = verified(reference, 375000);
    paystackLedger.set(reference, charge);
    const paid = await deliver({ event: "charge.success", data: { reference, paid_at: new Date().toISOString() } });
    assertEquals(paid.body.outcome, "updated", JSON.stringify(paid.body));
    assertEquals((await orderOf(placed.order_id)).status, "PAID");

    // a refund id is an at-most-once key and the local database persists, so one per run
    refundLedger.push({
      id: 900_000_000 + Math.floor(Math.random() * 100_000_000), status: "processed", amount: 375000, currency: "NGN",
      transaction: charge.id, transaction_reference: reference,
    });
    // F4: the webhook carries no refund id and no event timestamp
    const refunded = await deliver({
      event: "refund.processed",
      data: { status: "processed", transaction_reference: reference, refund_reference: null, amount: "375000", currency: "NGN" },
    });
    assertEquals([refunded.status, refunded.body.outcome], [200, "refunded"], JSON.stringify(refunded.body));
    assertEquals([(await paymentOf(reference)).payment_status, (await orderOf(placed.order_id)).status], ["REFUNDED", "REFUNDED"]);
  },
});

Deno.test({
  name: "cron functions reject a wrong secret",
  sanitizeOps: false,
  sanitizeResources: false,
  fn: async () => {
    for (const [fn, body] of [["reconcile-funds", { mode: "sweep" }], ["web-commission-release", {}]] as const) {
      const res = await cron(fn, body, "not-the-cron-secret");
      const text = await res.text();
      assertEquals(res.status, 401, `${fn}: ${text}`);
    }
  },
});

const support = (fn: string, body: unknown) =>
  fetch(`${FN}/${fn}`, { method: "POST", headers: { Origin: WEB, "content-type": "application/json" }, body: JSON.stringify(body) });

Deno.test({
  name: "support: open → staff reply → buyer read → buyer message → resolve → close",
  sanitizeOps: false,
  sanitizeResources: false,
  fn: async () => {
    // 1. a pre-purchase ticket for the TEAFAIR territory covering Ikeja
    const openBody = {
      idempotency_key: crypto.randomUUID(), turnstile_token: "pass", category: "DELIVERY",
      message: "Do you deliver to Ikeja?",
      customer: { name: "Ada Obi", phone: `+23480${String(Date.now()).slice(-6)}87` },
      location: { lga_id: IKEJA },
    };
    const opened = await support("support-ticket-open", openBody);
    const ticket = await opened.json();
    assertEquals(opened.status, 200, JSON.stringify(ticket));
    assert(/^TK-[0-9A-HJKMNP-TV-Z]{6}$/.test(ticket.public_reference));
    const secret: string = ticket.secret;
    const ref: string = ticket.public_reference;

    // 1b. a retry with the same idempotency key (the first reply was lost)
    // returns the same ticket and the same, working, secret
    const retried = await support("support-ticket-open", openBody);
    const again = await retried.json();
    assertEquals(retried.status, 200, JSON.stringify(again));
    assertEquals([again.public_reference, again.secret], [ref, secret]);
    const [row] = (await must(admin.from("support_tickets").select("id, tenant_id").eq("public_reference", ref))) ?? [];
    assertEquals(row.tenant_id, TEAFAIR);

    // 2. the territory's TM replies through PostgREST (which claims the ticket)
    const tmJwt = await signIn(users.tfTm.email);
    const tm = createClient(API, ANON, { auth: { persistSession: false }, global: { headers: { Authorization: `Bearer ${tmJwt}` } } });
    await must(tm.rpc("reply_ticket", { p_idempotency_key: crypto.randomUUID(), p_ticket_id: row.id, p_body: "Yes, we deliver to Ikeja." }));

    // 3. the buyer reads it back as "teafair"
    const readRes = await support("support-ticket-read", { public_reference: ref, secret });
    const read = await readRes.json();
    assertEquals(readRes.status, 200, JSON.stringify(read));
    const mine = (read.messages as Array<{ sender: string; body: string }>).map((m) => [m.sender, m.body]);
    assert(mine.some(([s, b]) => s === "teafair" && b === "Yes, we deliver to Ikeja."), JSON.stringify(read));

    // 4. the buyer follows up
    const followUp = await support("support-ticket-message", {
      idempotency_key: crypto.randomUUID(), public_reference: ref, secret, message: "Great, thank you.",
    });
    assertEquals(followUp.status, 200, await followUp.text());

    // 5. the same TM (the assignee) resolves and closes it
    for (const status of ["RESOLVED", "CLOSED"]) {
      await must(tm.rpc("update_ticket_status", { p_idempotency_key: crypto.randomUUID(), p_ticket_id: row.id, p_status: status }));
    }

    // 6. a closed conversation takes no more messages
    const late = await support("support-ticket-message", {
      idempotency_key: crypto.randomUUID(), public_reference: ref, secret, message: "One more thing.",
    });
    const lateBody = await late.json();
    assertEquals(late.status, 422, JSON.stringify(lateBody));
    assertEquals(lateBody.error.message, "This conversation is closed. Open a new ticket if you still need help.");

    // 7. a wrong secret is a 404
    const wrong = await support("support-ticket-read", { public_reference: ref, secret: "A".repeat(43) });
    assertEquals([wrong.status, (await wrong.json()).error.code], [404, "NOT_FOUND"]);
  },
});

// ── A5: verified checkout → dispatch → delivery → damage ticket → evidence ──
async function asUser(email: string) {
  const jwt = await signIn(email);
  const post = (fn: string, body: unknown, headers: Record<string, string> = {}) =>
    fetch(`${FN}/${fn}`, { method: "POST", headers: { Authorization: `Bearer ${jwt}`, "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
  const db = createClient(API, ANON, { auth: { persistSession: false }, global: { headers: { Authorization: `Bearer ${jwt}` } } });
  return { post, db };
}

// the signed URLs are built from the edge runtime's internal Storage address; reach them from the host
const fromHost = (url: string) => url.replace(/^https?:\/\/[^/]+/, API);

async function uploadTo(signedUrl: string, bytes: Uint8Array<ArrayBuffer>, type: string): Promise<void> {
  const form = new FormData();
  form.append("cacheControl", "3600");
  form.append("", new Blob([bytes], { type }));
  const res = await fetch(fromHost(signedUrl), { method: "PUT", headers: { apikey: ANON }, body: form });
  assert(res.ok, `upload failed with ${res.status}: ${await res.text()}`);
}

const photoBytes = (n: number): Uint8Array<ArrayBuffer> => new Uint8Array(n).fill(7);

// a codeless order placed through the verified checkout and paid
async function paidOrder(name: string, phoneNumber: string): Promise<Record<string, string | number | null>> {
  const placed = await place(codeless({ customer: { name, phone: phoneNumber, delivery_address: "5 Opebi Road, Ikeja" } }));
  const reference = String(placed.paystack_reference);
  paystackLedger.set(reference, verified(reference, 375000));
  const settled = await deliver({ event: "charge.success", data: { reference, paid_at: new Date().toISOString() } });
  assertEquals(settled.body.outcome, "updated", JSON.stringify(settled.body));
  assertEquals((await orderOf(placed.order_id)).status, "PAID");
  return placed;
}

Deno.test({
  name: "A5: verified checkout → dispatch → delivery code via WhatsApp → delivery → damage ticket with photo → evidence",
  sanitizeOps: false,
  sanitizeResources: false,
  fn: async () => {
    // 1-2. verification and consenting checkout (checkout() verifies through the fake WhatsApp)
    const buyerName = "Ada Obi";
    const buyerPhone = `+23480${String(Date.now()).slice(-6)}${buyer++ % 10}3`;
    const tag = await activePolicyTag();

    // a missing consent is refused before anything else
    const noConsent = await fetch(`${FN}/web-checkout`, {
      method: "POST", headers: { Origin: WEB, "content-type": "application/json" },
      body: JSON.stringify({ ...codeless(), accept_refund_policy: false, policy_version_tag: tag, phone_verification_token: "A".repeat(43) }),
    });
    const refused = await noConsent.json();
    assertEquals([noConsent.status, refused.error.message], [400, "You must accept the refund policy to place an order."]);

    const placed = await paidOrder(buyerName, buyerPhone);
    const orderId = String(placed.order_id);
    const [order] = (await must(admin.from("orders").select("policy_version_tag, policy_accepted_at").eq("id", orderId))) ?? [];
    assertEquals(order.policy_version_tag, tag);
    assert(order.policy_accepted_at);

    // 3. the warehouse manager dispatches; the code reaches the buyer over WhatsApp
    const wm = await asUser(users.tfWm.email);
    const dispatched = await wm.post("order-dispatch", { idempotency_key: crypto.randomUUID(), order_id: orderId, tracking_reference: `IT-${run}` });
    const dispatch = await dispatched.json();
    assertEquals(dispatched.status, 200, JSON.stringify(dispatch));
    assertEquals([dispatch.status, dispatch.delivery_code_sent, dispatch.channel], ["IN_TRANSIT", true, "WHATSAPP"], JSON.stringify(dispatch));
    assert(!JSON.stringify(dispatch).includes(buyerPhone.slice(1)), "the buyer's phone never reaches the dispatcher");
    const codeMessage = [...whatsappSends].reverse().find((m) => m.template === "teafair_delivery_code" && m.to === buyerPhone.slice(1))!;
    assert(codeMessage, "the delivery code message went out over the fake WhatsApp");
    assertEquals(codeMessage.params[0], placed.public_reference);
    const pin = codeMessage.params[1];
    assert(/^[0-9]{4}$/.test(pin));

    // 4. the territory's DSA uploads a delivery photo, a wrong code is refused, the right one delivers
    const dsa = await asUser(users.tfDsa.email);
    const photo = photoBytes(2048);
    const slotRes = await dsa.post("order-delivery-photo", {
      idempotency_key: crypto.randomUUID(), order_id: orderId, mime_type: "image/png", size_bytes: photo.length,
    });
    const slot = await slotRes.json();
    assertEquals(slotRes.status, 200, JSON.stringify(slot));
    await uploadTo(slot.upload_url, photo, "image/png");

    const wrongPin = pin === "0000" ? "1111" : "0000";
    const wrong = await dsa.post("order-delivery-confirm", {
      idempotency_key: crypto.randomUUID(), order_id: orderId, pin: wrongPin, photo_attachment_id: slot.attachment_id,
    });
    assertEquals([wrong.status, (await wrong.json()).error.code], [422, "WRONG_PIN"]);

    const confirmed = await dsa.post("order-delivery-confirm", {
      idempotency_key: crypto.randomUUID(), order_id: orderId, pin, photo_attachment_id: slot.attachment_id,
    });
    const delivered = await confirmed.json();
    assertEquals(confirmed.status, 200, JSON.stringify(delivered));
    assertEquals([delivered.status, delivered.delivered_via], ["DELIVERED", "FIELD_STAFF"]);
    assertEquals((await orderOf(orderId)).status, "DELIVERED");

    // 5. the buyer opens a DELIVERY ticket, requests an attachment, uploads it, posts with it
    const opened = await support("support-ticket-open", {
      idempotency_key: crypto.randomUUID(), turnstile_token: "pass", category: "DELIVERY", message: "The box arrived crushed.",
      customer: { name: buyerName, phone: buyerPhone },
      order: { public_reference: placed.public_reference, paystack_reference: placed.paystack_reference },
    });
    const ticket = await opened.json();
    assertEquals(opened.status, 200, JSON.stringify(ticket));
    const buyerSlotRes = await support("support-ticket-attachment", {
      idempotency_key: crypto.randomUUID(), public_reference: ticket.public_reference, secret: ticket.secret,
      mime_type: "image/jpeg", size_bytes: 1500,
    });
    const buyerSlot = await buyerSlotRes.json();
    assertEquals(buyerSlotRes.status, 200, JSON.stringify(buyerSlot));
    await uploadTo(buyerSlot.upload_url, photoBytes(1500), "image/jpeg");
    const posted = await support("support-ticket-message", {
      idempotency_key: crypto.randomUUID(), public_reference: ticket.public_reference, secret: ticket.secret,
      message: "Photo of the damage.", attachment_ids: [buyerSlot.attachment_id],
    });
    assertEquals(posted.status, 200, await posted.text());

    const readBack = await (await support("support-ticket-read", { public_reference: ticket.public_reference, secret: ticket.secret })).json();
    const urls = (readBack.messages as Array<{ attachments?: Array<{ url: string | null }> }>).flatMap((m) => m.attachments ?? []);
    assertEquals(urls.length, 1, JSON.stringify(readBack));
    assert(urls[0].url, "the buyer reads back a signed URL");

    // the ZSM sees that the ticket came within the 24-hour damage window
    const zsm = await asUser(users.tfZsm.email);
    const tickets = (await must(zsm.db.from("support_tickets").select("within_damage_window").eq("order_id", orderId))) ?? [];
    assertEquals(tickets.map((t: { within_damage_window: boolean | null }) => t.within_damage_window), [true]);

    // 6. the ZSM's dispute evidence bundle
    const evidenceRes = await zsm.post("order-dispute-evidence", { order_id: orderId });
    const evidence = await evidenceRes.json();
    assertEquals(evidenceRes.status, 200, JSON.stringify(evidence));
    assertEquals(evidence.consent.policy_version_tag, tag);
    assert(evidence.consent.policy_accepted_at && evidence.consent.content);
    assert(evidence.contact.phone_verified_at, "the WhatsApp verification is in the bundle");
    assertEquals(evidence.contact.phone_verified_channel, "WHATSAPP");
    assertEquals([evidence.fulfilment.pin_verified, evidence.fulfilment.delivered_via], [true, "FIELD_STAFF"]);
    assert(typeof evidence.fulfilment.delivery_photo.url === "string", "delivery photo URL");
    const evidenceAttachments = evidence.tickets[0].messages.flatMap((m: { attachments: Array<{ url: string | null }> }) => m.attachments);
    assertEquals(evidenceAttachments.length, 1);
    assert(typeof evidenceAttachments[0].url === "string", "ticket photo URL");
    assertEquals(evidence.tickets[0].within_damage_window, true);
    const text = JSON.stringify(evidence);
    assert(!text.includes('"storage_path"') && !text.includes('"bucket"'), "no Storage path or bucket leaves the gateway");

    // the signed photo URL works
    const fetched = await fetch(fromHost(String(evidence.fulfilment.delivery_photo.url)), { headers: { apikey: ANON } });
    assertEquals(fetched.status, 200);
    assertEquals((await fetched.arrayBuffer()).byteLength, 2048);
  },
});

Deno.test({
  name: "Sentry: a refused RPC reaches Sentry on the caller's trace, tagged with tenant and role, scrubbed",
  sanitizeOps: false,
  sanitizeResources: false,
  // only against this file's fake ingest; a real DSN sends to real Sentry instead
  ignore: !(Deno.env.get("SENTRY_DSN") ?? "").includes(`host.docker.internal:${FAKE_PORT}/`),
  fn: async () => {
    const traceId = crypto.randomUUID().replaceAll("-", "");
    const parentSpan = traceId.slice(0, 16);
    const wm = await asUser(users.tfWm.email);
    const res = await wm.post("order-dispatch", { idempotency_key: crypto.randomUUID(), order_id: crypto.randomUUID() }, {
      "sentry-trace": `${traceId}-${parentSpan}-1`,
      baggage: `sentry-trace_id=${traceId},sentry-sample_rate=1,sentry-sampled=true`,
    });
    await res.body?.cancel();
    assert(res.status === 422 || res.status === 403, `a refused dispatch, got ${res.status}`);

    type Item = { type: string; payload: Record<string, unknown> };
    const parse = (): Item[] => sentryEnvelopes.flatMap((body) => {
      const lines = body.split("\n").filter(Boolean);
      const out: Item[] = [];
      for (let i = 1; i + 1 < lines.length; i += 2) out.push({ type: JSON.parse(lines[i]).type, payload: JSON.parse(lines[i + 1]) });
      return out;
    });
    const onTrace = (i: Item) => (i.payload.contexts as { trace?: { trace_id?: string } } | undefined)?.trace?.trace_id === traceId;
    const deadline = Date.now() + 20_000;
    while (Date.now() < deadline && !(parse().some((i) => i.type === "event" && onTrace(i)) && parse().some((i) => i.type === "transaction" && onTrace(i)))) {
      await new Promise((r) => setTimeout(r, 250));
    }
    const event = parse().find((i) => i.type === "event" && onTrace(i))?.payload;
    const tx = parse().find((i) => i.type === "transaction" && onTrace(i))?.payload;
    assert(event && tx, "an event and a transaction arrive on the caller's trace within 20 s");

    const tags = event.tags as Record<string, string>;
    assertEquals([event.level, event.environment, tags.function, tags.gateway, tags.tenant_id, tags.tenant_role],
      ["warning", "local-integration", "order-dispatch", "user", TEAFAIR, "ASM"]);
    assert(["P0001", "42501"].includes(tags["db.sqlstate"]), tags["db.sqlstate"]);
    assertEquals(tags["rpc.function"], "mark_order_dispatched");
    const trace = (tx.contexts as { trace: { parent_span_id: string; op: string } }).trace;
    assertEquals([trace.parent_span_id, trace.op], [parentSpan, "http.server"]);
    assert((tx.spans as Array<{ op: string; description: string }>).some((s) => s.op === "db.rpc" && s.description === "rpc mark_order_dispatched"),
      "the RPC is a child span of the request");
    const raw = sentryEnvelopes.join("\n");
    assert(!raw.includes("eyJ"), "no JWT leaves the runtime");
    assert(!raw.includes(Deno.env.get("GATEWAY_SECRET") ?? "<unset>"), "the gateway secret never leaves the runtime");
  },
});

Deno.test({
  name: "A5: a failing WhatsApp falls back to SMS and the delivery log says so",
  sanitizeOps: false,
  sanitizeResources: false,
  fn: async () => {
    const buyerPhone = `+23480${String(Date.now()).slice(-6)}${buyer++ % 10}5`;
    const placed = await paidOrder("Bola Ade", buyerPhone);
    const orderId = String(placed.order_id);
    const wm = await asUser(users.tfWm.email);

    whatsappFailures = 1;
    let dispatch: Record<string, unknown>;
    try {
      const res = await wm.post("order-dispatch", { idempotency_key: crypto.randomUUID(), order_id: orderId });
      dispatch = await res.json();
      assertEquals(res.status, 200, JSON.stringify(dispatch));
    } finally {
      whatsappFailures = 0;
    }
    assertEquals([dispatch.status, dispatch.delivery_code_sent, dispatch.channel], ["IN_TRANSIT", true, "SMS"], JSON.stringify(dispatch));

    // R18: the router logs the dispatcher's tenant, so the tenant's ZSM reads the
    // log through PostgREST under RLS (notification_logs_select_zsm).
    const zsm = await asUser(users.tfZsm.email);
    const rows = (await must(
      zsm.db.from("notification_logs").select("tenant_id, channel, status, phone_last4")
        .eq("related_id", orderId).eq("purpose", "DELIVERY_CODE"),
    )) as Array<{ tenant_id: string; channel: string; status: string; phone_last4: string }>;
    const logs = rows.map((r) => `${r.channel}|${r.status}|${r.phone_last4}`);
    assert(logs.includes(`SMS|SENT|${buyerPhone.slice(-4)}`), JSON.stringify(rows));
    assert(logs.includes(`WHATSAPP|FAILED|${buyerPhone.slice(-4)}`), JSON.stringify(rows));
    assert(rows.every((r) => r.tenant_id === TEAFAIR), JSON.stringify(rows));

    // a DSA of the same tenant is not a ZSM: RLS hides the log
    const dsa = await asUser(users.tfDsa.email);
    const dsaRows = (await must(dsa.db.from("notification_logs").select("id").eq("related_id", orderId))) as unknown[];
    assertEquals(dsaRows.length, 0);
  },
});

// ── auth audit: sign-up, phone sign-in (send-auth-sms), recovery (send-auth-email) ──
const ngPhone = () => `23480${String(Date.now()).slice(-7)}${Math.floor(Math.random() * 10)}`;

async function phoneUser(member: boolean): Promise<{ id: string; phone: string }> {
  const p = ngPhone();
  const { user } = await must(admin.auth.admin.createUser({ phone: p, phone_confirm: true, user_metadata: { full_name: "IT phone" } }));
  if (member) {
    await must(admin.from("tenant_users").insert(
      { tenant_id: ids.tenant, profile_id: user!.id, role: "RETAIL_SHOP_OWNER", status: "ACTIVE", is_primary: true },
    ));
  }
  return { id: user!.id, phone: p };
}

Deno.test({
  name: "auth H1: anonymous sign-up is refused, metadata phone or not",
  sanitizeOps: false,
  sanitizeResources: false,
  fn: async () => {
    const email = `squat-${run}@teafair.test`;
    const res = await fetch(`${API}/auth/v1/signup`, {
      method: "POST",
      headers: { apikey: ANON, "content-type": "application/json" },
      body: JSON.stringify({ email, password: "squatter-pass-1", data: { phone: `+${phone(1)}` } }),
    });
    const body = await res.json();
    assertEquals([res.status, body.error_code], [422, "signup_disabled"], JSON.stringify(body));
    assertEquals((await must(admin.from("profiles").select("id").eq("email", email)))?.length, 0);
  },
});

Deno.test({
  name: "send-auth-sms: a member signs in by phone; the code arrives on WhatsApp",
  sanitizeOps: false,
  sanitizeResources: false,
  fn: async () => {
    const u = await phoneUser(true);
    const client = createClient(API, ANON, { auth: { persistSession: false } });
    const before = whatsappSends.length;
    await must(client.auth.signInWithOtp({ phone: `+${u.phone}` }));
    const sent = whatsappSends.slice(before).find((w) => w.to === u.phone);
    assert(sent, "the code went out on WhatsApp");
    assertEquals(sent.template, "teafair_otp");

    const { session } = await must(client.auth.verifyOtp({ phone: `+${u.phone}`, token: sent.params[0], type: "sms" }));
    const app = claimsOf(session!.access_token).app_metadata;
    assertEquals([app.active_tenant_id, app.tenant_role], [ids.tenant, "RETAIL_SHOP_OWNER"]);
    // the AUTH_OTP delivery log row is platform-level (no tenant), so no API
    // role can read it, the service role included; pgTAP 035 covers the write
  },
});

Deno.test({
  name: "send-auth-sms: an account with no membership gets no code",
  sanitizeOps: false,
  sanitizeResources: false,
  fn: async () => {
    const u = await phoneUser(false);
    const client = createClient(API, ANON, { auth: { persistSession: false } });
    const before = whatsappSends.length;
    const { error } = await client.auth.signInWithOtp({ phone: `+${u.phone}` });
    assert(error, "Supabase Auth relays the hook's refusal");
    // the hook's own refusal, not some other failure (a missing provider, a crash)
    assertEquals([error.status, error.message], [403, "This number has no Teafair access."]);
    assertEquals(whatsappSends.slice(before).filter((w) => w.to === u.phone).length, 0);
  },
});

Deno.test({
  name: "send-auth-email: password recovery mails a one-time verify link that lands on /reset-password",
  sanitizeOps: false,
  sanitizeResources: false,
  fn: async () => {
    const u = await createUser(91);
    const client = createClient(API, ANON, { auth: { persistSession: false } });
    const before = resendEmails.length;
    await must(client.auth.resetPasswordForEmail(u.email, { redirectTo: "http://127.0.0.1:3000/reset-password" }));
    const mail = resendEmails.slice(before).find((m) => m.to.includes(u.email));
    assert(mail, "Resend got the recovery email");
    assertEquals(mail.subject, "Set or reset your Teafair password");
    assert(mail.idempotencyKey?.endsWith(":recovery"), String(mail.idempotencyKey));

    const link = new URL(/href="([^"]+)"/.exec(mail.html)![1].replaceAll("&amp;", "&"));
    assertEquals(`${link.origin}${link.pathname}`, `${API}/auth/v1/verify`);
    assertEquals([link.searchParams.get("type"), link.searchParams.get("redirect_to")],
      ["recovery", "http://127.0.0.1:3000/reset-password"]);

    // following the link signs the user in for the reset, once
    const landed = await fetch(link, { redirect: "manual" });
    await landed.body?.cancel();
    const location = landed.headers.get("location") ?? "";
    assert(location.startsWith("http://127.0.0.1:3000/reset-password#access_token="), location.slice(0, 60));
    const again = await fetch(link, { redirect: "manual" });
    await again.body?.cancel();
    assert(!(again.headers.get("location") ?? "").includes("access_token="), "a recovery link works once");
  },
});

Deno.test({
  name: "send-auth-email: a hostile redirectTo never reaches the email",
  sanitizeOps: false,
  sanitizeResources: false,
  fn: async () => {
    const u = await createUser(12);
    const client = createClient(API, ANON, { auth: { persistSession: false } });
    const before = resendEmails.length;
    await client.auth.resetPasswordForEmail(u.email, { redirectTo: "https://evil.example/steal" });
    const mail = resendEmails.slice(before).find((m) => m.to.includes(u.email));
    assert(mail, "Resend got the recovery email");
    assert(!mail.html.includes("evil.example") && !mail.text.includes("evil.example"));
  },
});

Deno.test({
  name: "monvelo-agent-register: a ZSA registers a POS agent after Paystack resolves the account",
  sanitizeOps: false,
  sanitizeResources: false,
  fn: async () => {
    const zsmUser = await createUser(13);
    const zsaUser = await createUser(14);
    await must(admin.from("monvelo_tenant_settings").upsert({ tenant_id: ids.tenant, enabled: true }));
    const [zsm] = (await must(admin.from("tenant_users").insert(
      { tenant_id: ids.tenant, profile_id: zsmUser.id, role: "ZSM", status: "ACTIVE", is_primary: true },
    ).select("id"))) ?? [];
    await must(admin.from("tenant_users").insert(
      { tenant_id: ids.tenant, profile_id: zsaUser.id, role: "ZSA", zone_id: ids.zone, reports_to_id: zsm.id, status: "ACTIVE", is_primary: true },
    ));
    const zsa = await asUser(zsaUser.email);
    const body = (over: Record<string, unknown> = {}) => ({
      idempotency_key: crypto.randomUUID(), action: "register", business_name: "Ada POS", pos_network: "MONIEPOINT",
      network_agent_id: `mp-${run}`, contact_phone: "08031234567", latitude: 6.6, longitude: 3.35,
      address_text: "12 Allen Ave, Ikeja", settlement_account_number: "0123456789", settlement_bank_code: "058",
      network_kyc_reference: "KYC-1", settlement_account_name: "CLIENT NAME", ...over,
    });

    const first = body();
    const res = await zsa.post("monvelo-agent-register", first);
    const reply = await res.json();
    assertEquals(res.status, 200, JSON.stringify(reply));
    assertEquals([reply.status, reply.settlement_account_last4, reply.name_matches], ["PENDING", "6789", false]);
    assert(!JSON.stringify(reply).includes("0123456789"), "the full account number never comes back");

    const [row] = (await must(
      admin.from("monvelo_agents").select("status, settlement_account_last4, settlement_account_name, recruited_by")
        .eq("id", reply.agent_id),
    )) as Array<Record<string, string>>;
    assertEquals(
      [row.status, row.settlement_account_last4, row.settlement_account_name, row.recruited_by],
      ["PENDING", "6789", "ADA OBI STORES", zsaUser.id],
    );

    // a replay of the same key returns the same agent; a second recruit of the same POS agent is 409
    const replay = await (await zsa.post("monvelo-agent-register", first)).json();
    assertEquals(replay.agent_id, reply.agent_id);
    const dup = await zsa.post("monvelo-agent-register", body());
    assertEquals(dup.status, 409);
    await dup.body?.cancel();

    // an account Paystack cannot resolve is 422, and nothing is written
    const bad = await zsa.post("monvelo-agent-register", body({ network_agent_id: `mp2-${run}`, settlement_account_number: "0000000000" }));
    const badBody = await bad.json();
    assertEquals([bad.status, badBody.error.code], [422, "ACCOUNT_NOT_RESOLVED"]);
    assertEquals((await must(admin.from("monvelo_agents").select("id").eq("network_agent_id", `MP2-${run}`.toUpperCase())))?.length, 0);
  },
});

Deno.test({
  name: "monvelo-shop-consent: a ZSA starts consent, the owner's email carries the code, and the ZSA enrols the shop",
  sanitizeOps: false,
  sanitizeResources: false,
  fn: async () => {
    const zsmUser = await createUser(15);
    const zsaUser = await createUser(16);
    await must(admin.from("monvelo_tenant_settings").upsert({ tenant_id: ids.tenant, enabled: true }));
    const [zsm] = (await must(admin.from("tenant_users").insert(
      { tenant_id: ids.tenant, profile_id: zsmUser.id, role: "ZSM", status: "ACTIVE", is_primary: true },
    ).select("id"))) ?? [];
    await must(admin.from("tenant_users").insert(
      { tenant_id: ids.tenant, profile_id: zsaUser.id, role: "ZSA", zone_id: ids.zone, reports_to_id: zsm.id, status: "ACTIVE", is_primary: true },
    ));
    const [area] = (await must(admin.from("areas").insert(
      { tenant_id: ids.tenant, territory_id: ids.territory, area_name: `IT Allen ${run}` },
    ).select("id"))) ?? [];
    const owner = await must(admin.from("profiles").select("phone_number").eq("id", users.owner.id).single()) as { phone_number: string };
    const [shop] = (await must(admin.from("retail_shops").insert({
      shop_name: `IT consent ${run}`, contact_phone: owner.phone_number, owner_id: users.owner.id,
      density_category: "SUBURBAN", location: "SRID=4326;POINT(3.35 6.6)",
    }).select("id"))) ?? [];
    const zsa = await asUser(zsaUser.email);

    const before = resendEmails.length;
    const waBefore = whatsappSends.length;
    const key = crypto.randomUUID();
    const started = await zsa.post("monvelo-shop-consent", { idempotency_key: key, action: "start", shop_id: shop.id, area_id: area.id });
    const startedBody = await started.json();
    assertEquals(started.status, 200, JSON.stringify(startedBody));
    assert(!/"code"/.test(JSON.stringify(startedBody)), "the code never reaches the street agent");
    // A6 §23.6: one email to the owner's verified sign-in address, and no WhatsApp
    const code = await ownerCode(before);
    assertEquals(whatsappSends.length, waBefore, "nothing goes over WhatsApp");

    // a replay sends nothing more
    const replay = await zsa.post("monvelo-shop-consent", { idempotency_key: key, action: "start", shop_id: shop.id, area_id: area.id });
    await replay.body?.cancel();
    assertEquals(ownerEmails(before).length, 1);

    const wrong = await zsa.post("monvelo-shop-consent", {
      idempotency_key: crypto.randomUUID(), action: "enrol", challenge_id: startedBody.challenge_id, code: code === "000000" ? "111111" : "000000",
    });
    const wrongBody = await wrong.json();
    assertEquals([wrong.status, wrongBody.error.code], [422, "CONSENT_CODE_INVALID"]);

    const enrolled = await zsa.post("monvelo-shop-consent", {
      idempotency_key: crypto.randomUUID(), action: "enrol", challenge_id: startedBody.challenge_id, code,
    });
    const enrolledBody = await enrolled.json();
    assertEquals(enrolled.status, 200, JSON.stringify(enrolledBody));
    assert(/^SH-[A-Z2-7]{6}$/.test(enrolledBody.shop_code), enrolledBody.shop_code);
    consented = { zsa: zsaUser, area: area.id, shop: shop.id };
  },
});

Deno.test({
  name: "monvelo step 2 over PostgREST: a ZSA's trade order is requested, offered and claimed",
  sanitizeOps: false,
  sanitizeResources: false,
  fn: async () => {
    assert(consented, "runs after the monvelo-shop-consent test, on the shop it enrolled");
    // A6 §23: this flow predates the 2026-11-27 rulings, so it keeps same-day
    // supply, no practical cutoff and the 1,000 m radius (pgTAP 085/086 cover
    // the shipped values; `db reset` after the run restores them)
    await asPostgres()`update public.monvelo_platform_settings
      set supply_lead_days = 0, order_cutoff_local = time '23:59:59.999999', offer_radius_m = 1000`;
    // Lagos is UTC+1: today's date and ISO weekday there
    const lagos = new Date(Date.now() + 3600_000);
    const today = lagos.toISOString().slice(0, 10);
    const isodow = ((lagos.getUTCDay() + 6) % 7) + 1;

    await must(admin.from("monvelo_tenant_settings").upsert({ tenant_id: ids.tenant, enabled: true, opening_limit: 1000000 }));
    // Milo terms: the ZSM proposes; the CSM approves citing a BRAND_TERMS decision through
    // PostgREST, which resolves the 3-argument function (no overload remains)
    const zsm = await asUser(reps.zsm.email);
    const csm = await asUser(reps.csm.email);
    const proposed = await must(zsm.db.rpc("propose_monvelo_brand_terms", {
      p_idempotency_key: crypto.randomUUID(), p_brand: "Milo", p_rebate_bps: 200, p_interest_free_days: 14,
      p_late_charge_bps: 300, p_valid_from: today, p_valid_to: null,
    })) as { terms_id: string };
    const decision = await citableDecision(reps.csm, reps.zsm, "BRAND_TERMS", "Milo terms");
    const approved = await must(csm.db.rpc("approve_monvelo_brand_terms", {
      p_idempotency_key: crypto.randomUUID(), p_terms_id: proposed.terms_id, p_decision_id: decision,
    })) as { status: string };
    assertEquals(approved.status, "APPROVED");

    // today is a supply day in the shop's area; an ACTIVE agent ~400 m away pledges for it
    await must(admin.from("monvelo_supply_days").upsert({
      tenant_id: ids.tenant, area_id: consented.area, day_of_week: isodow, active: true, set_by: reps.zsm.id,
    }));
    const member = await createUser(80);
    const [agent] = (await must(admin.from("monvelo_agents").insert({
      business_name: `IT lender ${run}`, pos_network: "OPAY", network_agent_id: `IT-MV-${run}`.toUpperCase(),
      contact_phone: phone(80), location: "SRID=4326;POINT(3.35 6.6036)", address_text: "Allen Avenue",
      settlement_account_number: String(Date.now()).slice(-10), settlement_account_last4: "0000", settlement_bank_code: "058",
      settlement_account_name: `IT lender ${run}`, network_kyc_reference: `KYC-${run}`, recruited_by: consented.zsa.id,
      status: "ACTIVE", daily_cap: 1000000, per_financing_cap: 500000,
    }).select("id"))) as Array<{ id: string }>;
    await must(admin.from("monvelo_agent_members").insert({ agent_id: agent.id, profile_id: member.id }));
    await must(admin.from("monvelo_pledges").insert({
      tenant_id: ids.tenant, agent_id: agent.id, area_id: consented.area, supply_date: today,
      amount: 100000, remaining: 100000, pledged_by: member.id,
    }));

    // the ZSA places a trade order for the shop and requests its financing
    const zsa = await asUser(consented.zsa.email);
    const order = await must(zsa.db.rpc("place_trade_order", {
      p_idempotency_key: crypto.randomUUID(), p_shop_id: consented.shop,
      p_lines: [{ sku_code: "MILO-400", qty: 2 }], p_territory_id: ids.territory,
    })) as { order_id: string; total_amount: number };
    const requested = await must(zsa.db.rpc("request_monvelo_financing", {
      p_idempotency_key: crypto.randomUUID(), p_order_id: order.order_id,
    })) as { financing_id: string; reference: string; status: string; approval_required: boolean };
    assertEquals([requested.status, requested.approval_required], ["OFFERED", false]);
    assert(/^MV-[A-Z2-7]{8}$/.test(requested.reference), requested.reference);
    const status = await must(zsa.db.rpc("monvelo_order_financing_status", { p_order_ids: [order.order_id] })) as Array<{ financing_state: string }>;
    assertEquals(status.map((s) => s.financing_state), ["OFFERED"]);

    // the agent's member sees the offer, without the owner, and claims it
    const lender = await asUser(member.email);
    const offers = await must(lender.db.rpc("monvelo_open_offers", { p_agent_id: agent.id })) as Array<Record<string, unknown>>;
    const offer = offers.find((o) => o.financing_id === requested.financing_id);
    assert(offer, JSON.stringify(offers));
    assert(!/owner|phone/i.test(Object.keys(offer).join(",")), "no owner details in an offer");
    // A8 §6.2: the agent reads its quoted yield, then claims acknowledging it
    const quote = await must(lender.db.rpc("get_monvelo_offer_cover", {
      p_financing_id: requested.financing_id, p_agent_id: agent.id,
    })) as { cover_label: string; net_yield_bps: number }[];
    assertEquals(quote.length, 1, JSON.stringify(quote));
    assert(!/policy|shop/i.test(Object.keys(quote[0]).join(",")), "no policy details in a quote");
    const claimed = await must(lender.db.rpc("claim_monvelo_financing", {
      p_idempotency_key: crypto.randomUUID(), p_financing_id: requested.financing_id, p_agent_id: agent.id,
      p_expected_net_yield_bps: quote[0].net_yield_bps,
    })) as { status: string; principal: number };
    assertEquals([claimed.status, Number(claimed.principal)], ["CLAIMED", Number(order.total_amount)]);
    claimedMv = {
      financingId: requested.financing_id, reference: requested.reference, orderId: order.order_id,
      principal: Number(claimed.principal), agentId: agent.id, member, settlementName: `IT lender ${run}`,
    };
  },
});

// ── A6 Step 3: funding, delivery, repayment and the money sweep ────────────
// Time is moved, and Monvelo rows read, as postgres (DB_URL): no API role runs the sweeps.
let pg: ReturnType<typeof postgres> | undefined;
const asPostgres = () => (pg ??= postgres(Deno.env.get("DB_URL")!, { max: 1, onnotice: () => {} }));

// a Verify record for a Monvelo bank transfer (F1 reads authorization.*)
function transfer(reference: string, amountMinor: number, senderAccount: string, senderName: string): Record<string, unknown> {
  return {
    ...verified(reference, amountMinor), channel: "bank_transfer",
    authorization: { channel: "bank_transfer", sender_bank: "OPay", sender_bank_account_number: senderAccount, sender_name: senderName },
  };
}

// service_role reads no Monvelo table: read them as postgres (numerics come back as text)
async function financing(id: string): Promise<{
  status: string; outstanding: string | null; late_charge_amount: string; due_at: Date | null;
  funder_agent_id: string | null; paystack_reference: string | null;
}> {
  const [row] = await asPostgres()`
    select status, outstanding, late_charge_amount, due_at, funder_agent_id, paystack_reference
      from public.monvelo_financings where id = ${id}`;
  return row as Awaited<ReturnType<typeof financing>>;
}

// A6 §23.6: the Monvelo code emails sent to the shop owner since `before`
// (an index into the fake Resend's log)
function ownerEmails(before: number) {
  return resendEmails.slice(before).filter((e) => e.to.includes(users.owner.email) && /Monvelo/.test(e.subject));
}
// the one Monvelo code emailed to the shop owner since `before`
async function ownerCode(before: number): Promise<string> {
  const sent = ownerEmails(before);
  assertEquals(sent.length, 1, "one code to the owner's verified email");
  const code = sent[0].text.match(/Your code: ([0-9]{6})/)?.[1] ?? "";
  assert(/^[0-9]{6}$/.test(code), "the email carries a 6-digit code");
  assert(sent[0].idempotencyKey?.startsWith("monvelo-code:"), "keyed on its challenge");
  return Promise.resolve(code);
}

Deno.test({
  name: "monvelo step 3: the Ikeja lifecycle, with a payer mismatch, a lapsed claim and a default",
  sanitizeOps: false,
  sanitizeResources: false,
  fn: async () => {
    assert(claimedMv && consented, "runs after the step 2 test, on the financing it claimed");
    const mv = claimedMv;
    const lender = await asUser(mv.member.email);
    const zsm = await asUser(reps.zsm.email);
    const zsa = await asUser(consented.zsa.email);
    const sql = asPostgres();

    // 1. the member starts the bank transfer: Teafair's main account, no split, no callback, transfer only
    const fundKey = crypto.randomUUID();
    const fundRes = await lender.post("monvelo-fund", { idempotency_key: fundKey, financing_id: mv.financingId, agent_id: mv.agentId });
    const fund = await fundRes.json();
    assertEquals(fundRes.status, 200, JSON.stringify(fund));
    // R53: a retried key gets the stored checkout back; Paystack is not asked again
    const inits = initialized.length;
    const replayRes = await lender.post("monvelo-fund", { idempotency_key: fundKey, financing_id: mv.financingId, agent_id: mv.agentId });
    assertEquals([replayRes.status, await replayRes.json(), initialized.length], [200, fund, inits]);
    assert(fund.reference.startsWith(`${mv.reference}-`), fund.reference);
    const init = initialized.find((b) => b.reference === fund.reference)!;
    assertEquals(
      [init.amount, init.channels, init.subaccount, init.callback_url],
      [Math.round(mv.principal * 100), ["bank_transfer"], undefined, undefined],
    );

    // the claim lapses before the money lands (Review Focus 1): the offer sweep reopens the offer
    await sql`update public.monvelo_financings set claim_expires_at = now() - interval '1 second' where id = ${mv.financingId}`;
    await sql`select public.monvelo_sweep_offers()`;
    const claims = await sql`select outcome from public.monvelo_financing_claims where financing_id = ${mv.financingId}`;
    assertEquals([(await financing(mv.financingId)).status, claims.map((c) => c.outcome)], ["OFFERED", ["LAPSED"]]);

    // 2. a signed charge.success from the agent's own account still funds (nobody else holds
    //    the offer and the pledge covers it): FUNDED, the order PAID, a rebate payable DUE
    paystackLedger.set(fund.reference, transfer(fund.reference, Number(init.amount), "******0000", mv.settlementName.toUpperCase()));
    const settled = await deliver({ event: "charge.success", data: { reference: fund.reference, paid_at: new Date().toISOString() } });
    assertEquals([settled.status, settled.body.outcome], [200, "funded"], JSON.stringify(settled.body));
    const funded = await financing(mv.financingId);
    assertEquals([funded.status, funded.funder_agent_id, funded.paystack_reference], ["FUNDED", mv.agentId, fund.reference]);
    assertEquals((await orderOf(mv.orderId)).status, "PAID");
    const payables = await sql`select status from public.monvelo_rebate_payables where financing_id = ${mv.financingId}`;
    assertEquals(payables.map((p) => p.status), ["DUE"]);

    // a second financing for the shop is paid from someone else's account: flagged, still CLAIMED
    const order2 = await must(zsa.db.rpc("place_trade_order", {
      p_idempotency_key: crypto.randomUUID(), p_shop_id: consented.shop,
      p_lines: [{ sku_code: "MILO-400", qty: 1 }], p_territory_id: ids.territory,
    })) as { order_id: string };
    const fin2 = await must(zsa.db.rpc("request_monvelo_financing", {
      p_idempotency_key: crypto.randomUUID(), p_order_id: order2.order_id,
    })) as { financing_id: string; status: string };
    assertEquals(fin2.status, "OFFERED");
    const quote2 = await must(lender.db.rpc("get_monvelo_offer_cover", {
      p_financing_id: fin2.financing_id, p_agent_id: mv.agentId,
    })) as { net_yield_bps: number }[];
    await must(lender.db.rpc("claim_monvelo_financing", {
      p_idempotency_key: crypto.randomUUID(), p_financing_id: fin2.financing_id, p_agent_id: mv.agentId,
      p_expected_net_yield_bps: quote2[0].net_yield_bps,
    }));
    const fund2Res = await lender.post("monvelo-fund", { idempotency_key: crypto.randomUUID(), financing_id: fin2.financing_id, agent_id: mv.agentId });
    const fund2 = await fund2Res.json();
    assertEquals(fund2Res.status, 200, JSON.stringify(fund2));
    const init2 = initialized.find((b) => b.reference === fund2.reference)!;
    paystackLedger.set(fund2.reference, transfer(fund2.reference, Number(init2.amount), "******9999", "SOMEONE ELSE ENTERPRISES"));
    const mismatch = await deliver({ event: "charge.success", data: { reference: fund2.reference, paid_at: new Date().toISOString() } });
    assertEquals([mismatch.status, mismatch.body.outcome], [200, "payer_mismatch"], JSON.stringify(mismatch.body));
    assertEquals((await financing(fin2.financing_id)).status, "CLAIMED");
    const flags = await sql`select kind from public.monvelo_flags where financing_id = ${fin2.financing_id}`;
    assertEquals(flags.map((f) => f.kind), ["PAYER_MISMATCH"]);

    // 3. the ZSM dispatches the funded order: the stock leaves only now
    const dispatched = await must(zsm.db.rpc("dispatch_monvelo_financing", {
      p_idempotency_key: crypto.randomUUID(), p_financing_id: mv.financingId, p_tracking_reference: `IT-${run}`,
    })) as { order_status: string };
    assertEquals(dispatched.order_status, "IN_TRANSIT");

    // 4. the owner's code goes by email (A6 §23.6); the deliverer types it in: DELIVERED, the clock starts
    const before = resendEmails.length;
    const startRes = await zsm.post("monvelo-confirm-delivery", { idempotency_key: crypto.randomUUID(), action: "start", financing_id: mv.financingId });
    const start = await startRes.json();
    assertEquals(startRes.status, 200, JSON.stringify(start));
    assert(!/"code"/.test(JSON.stringify(start)), "the code never reaches the deliverer");
    const deliveryCode = await ownerCode(before);
    const confirmRes = await zsm.post("monvelo-confirm-delivery", {
      idempotency_key: crypto.randomUUID(), action: "confirm", challenge_id: start.challenge_id, code: deliveryCode,
    });
    const confirmed = await confirmRes.json();
    assertEquals([confirmRes.status, confirmed.confirmed], [200, true], JSON.stringify(confirmed));
    const delivered = await financing(mv.financingId);
    assertEquals([delivered.status, Number(delivered.outstanding)], ["DELIVERED", mv.principal]);
    assertEquals(delivered.due_at?.getTime(), new Date(confirmed.due_at).getTime());
    assertEquals((await orderOf(mv.orderId)).status, "DELIVERED");

    // 5. a part repayment, recorded by the member and confirmed with the owner's code
    const repay = async (amount: number) => {
      const mark = resendEmails.length;
      const recRes = await lender.post("monvelo-confirm-repayment", {
        idempotency_key: crypto.randomUUID(), action: "record", financing_id: mv.financingId, agent_id: mv.agentId, amount,
      });
      const rec = await recRes.json();
      assertEquals(recRes.status, 200, JSON.stringify(rec));
      assert(!/"code"/.test(JSON.stringify(rec)), "the code never reaches the recorder");
      const code = await ownerCode(mark);
      const okRes = await lender.post("monvelo-confirm-repayment", {
        idempotency_key: crypto.randomUUID(), action: "confirm", challenge_id: rec.challenge_id, code,
      });
      const ok = await okRes.json();
      assertEquals([okRes.status, ok.confirmed], [200, true], JSON.stringify(ok));
      return ok as { outstanding: number | string; status: string };
    };
    const part = 1000;
    assert(mv.principal > part, String(mv.principal));
    const first = await repay(part);
    assertEquals([Number(first.outstanding), first.status], [mv.principal - part, "DELIVERED"]);

    // 6. due_at passes; the money sweep applies the one late charge (Milo: 3% of what is left),
    //    and a second pass charges nothing more
    await sql`update public.monvelo_financings set due_at = now() - interval '1 minute' where id = ${mv.financingId}`;
    await sql`select public.monvelo_sweep_money()`;
    await sql`select public.monvelo_sweep_money()`;
    const late = Math.round((mv.principal - part) * 3) / 100;
    const defaulted = await financing(mv.financingId);
    assertEquals(
      [defaulted.status, Number(defaulted.late_charge_amount), Number(defaulted.outstanding)],
      ["DEFAULTED_WITH_LATE_CHARGE", late, mv.principal - part + late],
    );

    // 7. the rest repaid: REPAID_LATE
    const rest = await repay(mv.principal - part + late);
    assertEquals([Number(rest.outstanding), rest.status], [0, "REPAID_LATE"]);

    // readers over PostgREST (Review Focus 5): the TENANT_ADMIN reads the payment without
    // Paystack's payload or any Monvelo column, the financing without its lender, and the ledger
    const taUser = await createUser(81);
    await must(admin.from("tenant_users").insert(
      { tenant_id: ids.tenant, profile_id: taUser.id, role: "TENANT_ADMIN", status: "ACTIVE", is_primary: true },
    ));
    const ta = await asUser(taUser.email);
    const paid = await must(ta.db.from("payments").select("id, amount, payment_status, paystack_reference, order_id")
      .eq("paystack_reference", fund.reference)) as Array<Record<string, unknown>>;
    assertEquals(paid.map((p) => [p.payment_status, Number(p.amount), p.order_id]), [["SUCCESS", mv.principal, mv.orderId]]);
    for (const column of ["gateway_response_payload", "monvelo_financing_id", "monvelo_agent_id", "monvelo_started_by"]) {
      const { error } = await ta.db.from("payments").select(column).eq("paystack_reference", fund.reference);
      assertEquals(error?.code, "42501", `${column}: ${JSON.stringify(error)}`);
    }
    const { error: lenderColumn } = await ta.db.from("monvelo_financings").select("funder_agent_id").eq("id", mv.financingId);
    assertEquals(lenderColumn?.code, "42501");
    const [seen] = await must(ta.db.from("monvelo_financings").select("status, outstanding").eq("id", mv.financingId)) as Array<Record<string, unknown>>;
    assertEquals([seen.status, Number(seen.outstanding)], ["REPAID_LATE", 0]);
    const gross = await must(ta.db.from("monvelo_tenant_ledger_entries").select("amount")
      .eq("financing_id", mv.financingId).eq("entry_type", "FUNDED_GROSS")) as Array<{ amount: number }>;
    assertEquals(gross.map((e) => Number(e.amount)), [mv.principal]);
  },
});

// ── A8: cover uploads, the declarations drain and the insurer webhook ─────
// Needs MONVELO_MOCK_INSURER_SECRET in the functions env (any value; the test
// signs with the same one). Insurer rows are per run: Monvelo rows are never deleted.
Deno.test({
  name: "monvelo A8: a policy upload is signed for the area's ZSA only; the cron drains declarations; the webhook verifies and dedupes",
  sanitizeOps: false,
  sanitizeResources: false,
  fn: async () => {
    const { signMockWebhook } = await import("../_shared/insurance/mock.ts");
    const MOCK_SECRET = Deno.env.get("MONVELO_MOCK_INSURER_SECRET") ?? "";
    assert(MOCK_SECRET.length > 0, "set MONVELO_MOCK_INSURER_SECRET in the functions env");
    assert(consented, "the consent test enrols the shop this test uses");
    const sql = asPostgres();

    // monvelo-cover-upload: the shop's area ZSA gets a signed slot under the shop's folder and uploads
    const zsa = await asUser(consented.zsa.email);
    const up = await zsa.post("monvelo-cover-upload",
      { purpose: "SHOP_POLICY", subject_id: consented.shop, content_type: "application/pdf", byte_length: 512 });
    const upBody = await up.json();
    assertEquals(up.status, 200, JSON.stringify(upBody));
    assertEquals(upBody.bucket, "monvelo-shop-policies");
    assert(String(upBody.path).startsWith(`${consented.shop}/`), upBody.path);
    await uploadTo(upBody.upload_url, new TextEncoder().encode("%PDF-1.4 integration\n").slice(), "application/pdf");
    const dsa = await asUser(users.dsa.email);
    const refused = await dsa.post("monvelo-cover-upload",
      { purpose: "SHOP_POLICY", subject_id: consented.shop, content_type: "application/pdf", byte_length: 512 });
    assertEquals(refused.status, 403);
    await refused.body?.cancel();

    // a MOCK insurer and two declarations: one it accepts, one (…REJ) it declines
    const code = `IT${run.toUpperCase().replace(/[^A-Z0-9]/g, "")}`;
    const [ins] = await sql`
      insert into public.monvelo_insurers (code, legal_name, naicom_licence_no, api_provider, created_by)
      values (${code}, 'Integration Mock', 'NAICOM-IT', 'MOCK', ${users.tm.id}) returning id`;
    const [ok] = await sql`select public.monvelo_enqueue_declaration(${ids.tenant}::uuid, 'GIT_DECLARE', ${ins.id}::uuid,
      'monvelo_order_git_cover', gen_random_uuid(), '{"financing_reference": "MV-ITACCEPT"}'::jsonb) as id`;
    const [no] = await sql`select public.monvelo_enqueue_declaration(${ids.tenant}::uuid, 'GIT_DECLARE', ${ins.id}::uuid,
      'monvelo_order_git_cover', gen_random_uuid(), '{"financing_reference": "MV-ITTESTREJ"}'::jsonb) as id`;

    // monvelo-insurance-declare: the cron secret first, then the drain
    const denied = await fetch(`${FN}/monvelo-insurance-declare`, { method: "POST", headers: { "x-cron-secret": "wrong" }, body: "{}" });
    assertEquals(denied.status, 401);
    await denied.body?.cancel();
    const drained = await fetch(`${FN}/monvelo-insurance-declare`, { method: "POST", headers: { "x-cron-secret": CRON_SECRET }, body: "{}" });
    const counts = await drained.json();
    assertEquals(drained.status, 200, JSON.stringify(counts));
    assert(counts.accepted >= 1 && counts.rejected >= 1, JSON.stringify(counts));
    const rows = await sql`select id::text, status from public.monvelo_insurance_declarations where id in (${ok.id}, ${no.id})`;
    assertEquals(Object.fromEntries(rows.map((r) => [r.id, r.status])), { [ok.id]: "ACCEPTED", [no.id]: "REJECTED" });

    // monvelo-insurance-webhook: signed, verified, recorded once
    const hook = async (body: string, secret = MOCK_SECRET) => {
      const ts = String(Math.floor(Date.now() / 1000));
      const res = await fetch(`${FN}/monvelo-insurance-webhook?insurer=${code}`, {
        method: "POST", body,
        headers: { "x-insurer-signature": await signMockWebhook(secret, ts, body), "x-insurer-timestamp": ts },
      });
      return { status: res.status, body: await res.json() };
    };
    const event = JSON.stringify({ event_id: `it-${run}`, type: "policy.renewed" });
    assertEquals(await hook(event), { status: 200, body: { event_id: `it-${run}`, ignored: true } });
    assertEquals(await hook(event), { status: 200, body: { duplicate: true } });
    assertEquals((await hook(event, "not-the-secret")).status, 401);
    const missing = await hook(JSON.stringify({
      event_id: `it-${run}-x`, type: "claim.settled", claim_reference: "IC-AAAAAAAA", settled_amount: "100.00", payout_reference: "P",
    }));
    assertEquals(missing.status, 422);
    const [{ n }] = await sql`select count(*)::int as n from public.monvelo_insurer_events where insurer_id = ${ins.id}`;
    assertEquals(n, 1, "only the accepted event is recorded; the refused one stays retryable");
  },
});

// ── G1: account-invite creates the account a first-time invitee lacks ─────
// The ZSM's tenant invite, the CSM's tenant invite and the DSA's premise
// registration, each for an email with no account; then a replay, a role the
// inviter may not create, and a role the gateway never creates.
Deno.test({
  name: "account-invite: ZSM, CSM and DSA invite first-time people; a replay creates nothing; scope is the database's",
  sanitizeOps: false,
  sanitizeResources: false,
  fn: async () => {
    const fresh = (who: string) => `it-${run}-g1-${who}@teafair.test`;
    // profiles mirror auth.users' confirmed email (handle_new_user); the Admin API gives the rest
    const profilesFor = async (email: string) =>
      (await must(admin.from("profiles").select("id").eq("email", email))) as Array<{ id: string }>;
    const accountOf = async (email: string) => {
      const [p] = await profilesFor(email);
      return p ? (await must(admin.auth.admin.getUserById(p.id))).user : null;
    };
    const memberOf = async (id: string) =>
      ((await must(admin.from("tenant_users").select("profile_id, role, status, territory_id, reports_to_id").eq("id", id))) as Array<Record<string, string>>)[0];

    // the ZSM invites a DSA under the territory's DSM
    const zsm = await asUser(reps.zsm.email);
    const dsaEmail = fresh("dsa");
    assertEquals(await accountOf(dsaEmail), null);
    const zsmKey = crypto.randomUUID();
    const zsmBody = {
      kind: "TENANT_INVITE", idempotency_key: zsmKey, email: dsaEmail.toUpperCase(), full_name: "New Field Rep",
      role: "DSA", territory_id: ids.territory, reports_to_id: ids.dsm,
    };
    const invited = await zsm.post("account-invite", zsmBody);
    const invitedBody = await invited.json();
    assertEquals(invited.status, 200, JSON.stringify(invitedBody));
    assertEquals(invitedBody.status, "INVITED");
    assertEquals(invitedBody.account_created, true);
    assert(!JSON.stringify(invitedBody).includes(dsaEmail), "the reply never carries the address");
    const dsaAccount = await accountOf(dsaEmail);
    assert(dsaAccount, "the account exists");
    assert(dsaAccount.email_confirmed_at, "with a confirmed email");
    assertEquals(dsaAccount.user_metadata?.full_name, "New Field Rep");
    assertEquals(await memberOf(invitedBody.tenant_user_id),
      { profile_id: dsaAccount.id, role: "DSA", status: "INVITED", territory_id: ids.territory, reports_to_id: ids.dsm });

    // a retry with the same key replays: the same membership, no second account
    const replay = await zsm.post("account-invite", zsmBody);
    const replayBody = await replay.json();
    assertEquals(replay.status, 200, JSON.stringify(replayBody));
    assertEquals(replayBody.tenant_user_id, invitedBody.tenant_user_id);
    assertEquals(replayBody.account_created, false);
    assertEquals((await profilesFor(dsaEmail)).length, 1);

    // the CSM invites a finance officer
    const csm = await asUser(reps.csm.email);
    const finEmail = fresh("fin");
    const fin = await csm.post("account-invite", { kind: "TENANT_INVITE", idempotency_key: crypto.randomUUID(), email: finEmail, role: "FINANCE_OFFICER" });
    const finBody = await fin.json();
    assertEquals(fin.status, 200, JSON.stringify(finBody));
    assertEquals(finBody.account_created, true);
    const finAccount = await accountOf(finEmail);
    assert(finAccount?.email_confirmed_at, "the finance officer's account is confirmed");
    assertEquals((await memberOf(finBody.tenant_user_id)).role, "FINANCE_OFFICER");

    // scope is the database's: the CSM cannot invite a DSA, and no account is made for it
    const csmDsaEmail = fresh("csm-dsa");
    const outOfScope = await csm.post("account-invite", {
      kind: "TENANT_INVITE", idempotency_key: crypto.randomUUID(), email: csmDsaEmail, role: "DSA", territory_id: ids.territory, reports_to_id: ids.dsm,
    });
    assertEquals(outOfScope.status, 403, await outOfScope.text());
    assertEquals(await accountOf(csmDsaEmail), null, "a refused invite creates no account");

    // the gateway never creates a tenant admin, a CSM or a ZSM (the schema refuses it before any RPC)
    const admin_ = await zsm.post("account-invite", { kind: "TENANT_INVITE", idempotency_key: crypto.randomUUID(), email: fresh("ta"), role: "TENANT_ADMIN" });
    assertEquals(admin_.status, 400, await admin_.text());
    assertEquals(await accountOf(fresh("ta")), null);

    // the DSA registers a first-time premise retailer
    const dsa = await asUser(users.dsa.email);
    const retailerEmail = fresh("kiosk");
    const reg = await dsa.post("account-invite", {
      kind: "PREMISE_RETAILER", idempotency_key: crypto.randomUUID(), email: retailerEmail, full_name: "New Kiosk",
      premise_name: `IT Kiosk ${run}`, premise_kind: "SHOP", address: "9 New Road, Ikeja",
    });
    const regBody = await reg.json();
    assertEquals(reg.status, 200, JSON.stringify(regBody));
    assertEquals(regBody.account_created, true);
    assert(regBody.premise_id, "the premise is registered");
    const retailerAccount = await accountOf(retailerEmail);
    assert(retailerAccount?.email_confirmed_at, "the retailer's account is confirmed");
    assertEquals(await memberOf(regBody.tenant_user_id),
      { profile_id: retailerAccount.id, role: "PREMISE_RETAILER", status: "INVITED", territory_id: ids.territory, reports_to_id: ids.dsa });

    // no caller, no invite
    const anon = await fetch(`${FN}/account-invite`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(zsmBody) });
    assertEquals(anon.status, 401);
    await anon.body?.cancel();
  },
});

Deno.test({
  name: "teardown",
  sanitizeOps: false,
  sanitizeResources: false,
  fn: async () => {
    // R58: the postgres connection closes even if the fake's shutdown throws
    try {
      await fakePaystack.shutdown();
    } finally {
      const sql = pg;
      pg = undefined;
      await sql?.end({ timeout: 5 });
    }
  },
});
