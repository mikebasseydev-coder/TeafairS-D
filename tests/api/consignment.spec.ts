// B8d API tests (the consignment fulfilment centre) against the local stack,
// as the seeded personas, through PostgREST under the caller's JWT: the way
// the app calls them, with PostgREST's own guards (pg-safeupdate included,
// which pgTAP's psql session does not load). The DB connection only arranges
// a fresh cleared depot order, so a run leaves the seeded ones for the device
// check; every assertion reads what the persona may see.
//
// Prerequisites: `supabase start`, `pnpm db:seed`.
import { randomUUID } from "node:crypto";
import path from "node:path";
import { config as loadEnv } from "dotenv";
import { expect, type APIRequestContext, test } from "@playwright/test";
import { openDb, PASSWORD, SEED } from "../../supabase/seed";

loadEnv({ path: path.join(__dirname, "..", "..", "supabase", ".env.test.local"), quiet: true });
const API_KEY = process.env.PUBLISHABLE_KEY || process.env.ANON_KEY || "";
const PHONE = /\+?234\d{9,10}|\b0[789]0\d{8}\b/;

type Session = { token: string };

async function session(request: APIRequestContext, email: string): Promise<Session> {
  let status = 0;
  for (const deadline = Date.now() + 45_000; ;) {
    try {
      const res = await request.post("/auth/v1/token?grant_type=password", {
        headers: { apikey: API_KEY, "Content-Type": "application/json" },
        data: { email, password: PASSWORD },
      });
      status = res.status();
      if (status === 200) return { token: (await res.json()).access_token as string };
      if (status < 500) break;
    } catch {
      // stack still restarting
    }
    if (Date.now() > deadline) break;
    await new Promise((r) => setTimeout(r, 1_000));
  }
  throw new Error(`sign-in for ${email} answered ${status}`);
}

function rpc(request: APIRequestContext, s: Session, name: string, args: Record<string, unknown> = {}) {
  return request.post(`/rest/v1/rpc/${name}`, {
    headers: { apikey: API_KEY, Authorization: `Bearer ${s.token}`, "Content-Type": "application/json" },
    data: args,
  });
}

const lagosToday = () => new Date(Date.now() + 3_600_000).toISOString().slice(0, 10);
const lagosYesterday = () => new Date(Date.now() + 3_600_000 - 86_400_000).toISOString().slice(0, 10);

test.describe.configure({ mode: "serial" });

let lm: Session;
let finance: Session;
let admin: Session;
let stockist: Session;
let orderId: string;

test.beforeAll(async ({ request }) => {
  expect(API_KEY, "supabase/.env.test.local must hold the local publishable/anon key").not.toBe("");
  lm = await session(request, SEED.users.warehouse.email);
  finance = await session(request, SEED.users.finance.email);
  admin = await session(request, SEED.users.tenantAdmin.email);
  stockist = await session(request, SEED.users.stockist.email);

  // a fresh bank transfer order at the Ojodu depot that Finance has cleared (as approve_trade_order_payment would)
  const db = openDb();
  try {
    await db.begin(async (tx) => {
      const [asa] = await tx<{ id: string }[]>`select id from public.profiles where email = ${SEED.users.asa.email}`;
      const [fin] = await tx<{ id: string }[]>`select id from public.profiles where email = ${SEED.users.finance.email}`;
      const [o] = await tx<{ id: string }[]>`
        insert into public.orders (tenant_id, channel, retail_shop_id, agent_id, teafair_agent_id, total_amount, status,
                                   territory_id, fulfilment_warehouse_id, settlement_method, placed_by)
        values (${SEED.teafairTenantId}, 'FIELD_SALES', ${SEED.ownedShopId}, ${asa.id}, ${asa.id}, 12000, 'PENDING',
                ${SEED.ojoduTerritoryId}, ${SEED.ojoduDepotId}, 'BANK_TRANSFER', ${asa.id})
        returning id`;
      orderId = o.id;
      await tx`insert into public.order_items (tenant_id, order_id, sku_code, qty, unit_price)
               values (${SEED.teafairTenantId}, ${o.id}, 'PURERIGIN-COCONUT-OIL-200ML', 3, 4000)`;
      await tx`select public.stock_reserve_order(o, now() + interval '1 day') from public.orders o where o.id = ${o.id}`;
      await tx`insert into public.trade_payment_clearances (order_id, tenant_id, transfer_reference, amount, cleared_by)
               values (${o.id}, ${SEED.teafairTenantId}, ${"API-GTB-" + randomUUID().slice(0, 8).toUpperCase()}, 12000, ${fin.id})`;
    });
  } finally {
    await db.end();
  }
});

test.afterAll(async () => {
  // the order leaves the depot's stock as it found it
  const db = openDb();
  try {
    await db`update public.orders set status = 'CANCELLED' where id = ${orderId} and status = 'PENDING'`;
    await db`select public.stock_release_order(${SEED.teafairTenantId}, ${orderId}, 'CANCELLED')`;
  } finally {
    await db.end();
  }
});

test("the LM reads every depot's consignment stock and what waits for release; no phone", async ({ request }) => {
  const res = await rpc(request, lm, "get_stockist_inventory");
  expect(res.status()).toBe(200);
  const text = await res.text();
  expect(text).not.toMatch(PHONE);
  const body = JSON.parse(text);
  expect(body.can_release).toBe(true);
  const row = body.to_release.find((r: { order_id: string }) => r.order_id === orderId);
  expect(row).toMatchObject({ stage: "AWAITING_RELEASE", can_release: true });
  const depot = body.depots.find((d: { warehouse_id: string }) => d.warehouse_id === SEED.ojoduDepotId);
  expect(depot.sla).toMatchObject({ handling_fee_kind: "PER_UNIT", shrinkage_tolerance_bps: 50 });
});

test("segregation of duties: Finance never releases, the stockist reads no inventory, nobody writes the table", async ({ request }) => {
  expect((await rpc(request, finance, "approve_trade_stock_release", { p_idempotency_key: randomUUID(), p_order_id: orderId })).status()).toBe(403);
  expect((await rpc(request, stockist, "get_stockist_inventory")).status()).toBe(403);
  expect((await rpc(request, lm, "approve_trade_order_payment", {
    p_idempotency_key: randomUUID(), p_order_id: orderId, p_reference: "API-LM-0001" })).status()).toBe(403);
  const write = await request.post("/rest/v1/trade_stock_releases", {
    headers: { apikey: API_KEY, Authorization: `Bearer ${lm.token}`, "Content-Type": "application/json" },
    data: { order_id: orderId, tenant_id: SEED.teafairTenantId, warehouse_id: SEED.ojoduDepotId },
  });
  expect([401, 403]).toContain(write.status());
});

test("the LM releases the cleared order once; the stockist can then confirm it", async ({ request }) => {
  const key = randomUUID();
  const first = await rpc(request, lm, "approve_trade_stock_release", { p_idempotency_key: key, p_order_id: orderId });
  expect(first.status()).toBe(200);
  const replay = await rpc(request, lm, "approve_trade_stock_release", { p_idempotency_key: key, p_order_id: orderId });
  expect(await replay.json()).toEqual(await first.json());
  const again = await rpc(request, lm, "approve_trade_stock_release", { p_idempotency_key: randomUUID(), p_order_id: orderId });
  expect(again.status()).toBe(400);
  expect((await again.json()).message).toBe("this order's stock is already released");

  const orders = await (await rpc(request, stockist, "get_stockist_orders")).json();
  expect(orders.to_confirm).toEqual(
    expect.arrayContaining([expect.objectContaining({ order_id: orderId, payment_cleared: true, stock_released: true })]));
});

test("close of business runs through PostgREST; a variance cannot be signed off without a note", async ({ request }) => {
  for (const day of [lagosYesterday(), lagosToday()]) {
    const run = await rpc(request, lm, "run_daily_stockist_cob_reconciliation", { p_idempotency_key: randomUUID(), p_business_date: day });
    expect(run.status(), `run ${day}`).toBe(200);
  }
  const cob = await (await rpc(request, lm, "get_stockist_cob", { p_business_date: lagosToday() })).json();
  const today = cob.depots.find((d: { warehouse_id: string }) => d.warehouse_id === SEED.ojoduDepotId).reconciliation;
  expect(today).toMatchObject({ provisional: true, can_sign_off: false });
  const early = await rpc(request, lm, "sign_off_stockist_cob", { p_idempotency_key: randomUUID(), p_reconciliation_id: today.reconciliation_id, p_note: "too early to sign" });
  expect(early.status()).toBe(400);

  const y = await (await rpc(request, lm, "get_stockist_cob", { p_business_date: lagosYesterday() })).json();
  const rec = y.depots.find((d: { warehouse_id: string }) => d.warehouse_id === SEED.ojoduDepotId).reconciliation;
  if (rec.status === "VARIANCE_DETECTED" && rec.signed_off_at === null) {
    const bare = await rpc(request, lm, "sign_off_stockist_cob", { p_idempotency_key: randomUUID(), p_reconciliation_id: rec.reconciliation_id, p_note: "ok" });
    expect(bare.status()).toBe(400);
    expect((await bare.json()).message).toBe("explain the variance in a note of at least 10 characters");
  }
});

test("Finance and the TENANT_ADMIN read COB and never run it; the TENANT_ADMIN never releases", async ({ request }) => {
  for (const s of [finance, admin]) {
    const res = await rpc(request, s, "get_stockist_cob");
    expect(res.status()).toBe(200);
    expect((await res.json()).can_run).toBe(false);
    expect((await rpc(request, s, "run_daily_stockist_cob_reconciliation", { p_idempotency_key: randomUUID(), p_business_date: lagosToday() })).status()).toBe(403);
  }
  const inv = await rpc(request, admin, "get_stockist_inventory");
  expect(inv.status()).toBe(200);
  expect((await inv.json()).can_release).toBe(false);
  expect((await rpc(request, stockist, "get_stockist_cob")).status()).toBe(403);
});
