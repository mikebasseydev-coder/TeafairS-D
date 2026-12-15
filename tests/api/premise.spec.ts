// B9 API tests (the premise-based retailer) against the local stack, as the
// seeded personas, through PostgREST and the gateways under the caller's JWT:
// the retailer books a shop pickup, Finance clears it, the shop owner puts it
// on the counter (trade-pickup-ready) and confirms the collector's code
// (trade-delivery-confirm); the stock credit and the attribution appear only
// then. The API env's Resend is inert, so the code cannot be read from an
// email: the DB connection sets a known code on the open handover (a fixture,
// as the code is only ever stored hashed), and every assertion reads what the
// persona may see.
//
// Prerequisites: `supabase start`, `pnpm db:seed`, `pnpm functions:serve:api`.
import { randomUUID } from "node:crypto";
import path from "node:path";
import { config as loadEnv } from "dotenv";
import { expect, type APIRequestContext, test } from "@playwright/test";
import { openDb, PASSWORD, SEED } from "../../supabase/seed";

loadEnv({ path: path.join(__dirname, "..", "..", "supabase", ".env.test.local"), quiet: true });
const API_KEY = process.env.PUBLISHABLE_KEY || process.env.ANON_KEY || "";
const PHONE = /\+?234\d{9,10}|\b0[789]0\d{8}\b/;
const CODE = "135790";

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

const headers = (s: Session) => ({ apikey: API_KEY, Authorization: `Bearer ${s.token}`, "Content-Type": "application/json" });
const rpc = (request: APIRequestContext, s: Session, name: string, args: Record<string, unknown> = {}) =>
  request.post(`/rest/v1/rpc/${name}`, { headers: headers(s), data: args });
const fn = (request: APIRequestContext, s: Session, name: string, body: Record<string, unknown>) =>
  request.post(`/functions/v1/${name}`, { headers: headers(s), data: body });

test.describe.configure({ mode: "serial" });

let reseller: Session;
let owner: Session;
let finance: Session;
let dsa: Session;
let orderId: string;

test.beforeAll(async ({ request }) => {
  expect(API_KEY, "supabase/.env.test.local must hold the local publishable/anon key").not.toBe("");
  reseller = await session(request, SEED.users.reseller.email);
  owner = await session(request, SEED.users.shopOwner.email);
  finance = await session(request, SEED.users.finance.email);
  dsa = await session(request, SEED.users.dsa.email);
});

test.afterAll(async () => {
  // a run that stops halfway leaves no open pickup for the device check
  if (!orderId) return;
  const db = openDb();
  try {
    await db`update public.orders set status = 'CANCELLED' where id = ${orderId} and status = 'PENDING'`;
  } finally {
    await db.end();
  }
});

test("the retailer reads its home and shelf: three modes, bank transfer only, no phone", async ({ request }) => {
  const home = await rpc(request, reseller, "get_reseller_home");
  expect(home.status()).toBe(200);
  const text = await home.text();
  expect(text).not.toMatch(PHONE);
  expect(JSON.parse(text)).toMatchObject({ dsa: SEED.users.dsa.name, modes: { SHOP_PICKUP: true, STOCKIST_PICKUP: true, DIRECT_DISPATCH: true } });
  const cat = await (await rpc(request, reseller, "get_premise_catalogue")).json();
  expect(cat.settlements).toEqual(["BANK_TRANSFER"]);
  expect(cat.shops.map((s: { shop_name: string }) => s.shop_name)).toContain(SEED.ownedShopName);
  const monvelo = await rpc(request, reseller, "place_premise_order", {
    p_idempotency_key: randomUUID(),
    p_lines: [{ sku_code: "PURERIGIN-COCONUT-OIL-200ML", qty: 3 }],
    p_mode: "DIRECT_DISPATCH",
    p_settlement: "MONVELO",
  });
  expect(monvelo.status()).toBe(400);
});

test("the retailer books a shop pickup; nothing is handed over before Finance clears it", async ({ request }) => {
  const placed = await rpc(request, reseller, "place_premise_order", {
    p_idempotency_key: randomUUID(),
    p_lines: [{ sku_code: "PURERIGIN-COCONUT-OIL-200ML", qty: 3 }],
    p_mode: "SHOP_PICKUP",
    p_shop_id: SEED.ownedShopId,
  });
  expect(placed.status()).toBe(200);
  orderId = (await placed.json()).order_id;

  const early = await fn(request, owner, "trade-pickup-ready", { idempotency_key: randomUUID(), order_id: orderId });
  expect(early.status()).toBe(422);
  expect((await early.json()).message ?? JSON.stringify(await early.json())).toMatch(/awaiting Finance/);

  const pickups = await rpc(request, owner, "get_shop_pickups");
  const ptext = await pickups.text();
  expect(ptext).not.toMatch(PHONE);
  const row = JSON.parse(ptext).pickups.find((p: { order_id: string }) => p.order_id === orderId);
  expect(row).toMatchObject({ stage: "AWAITING_FINANCE", handling_fee: 300 });
});

test("Finance clears it; the owner puts it on the counter; the credit waits for the code", async ({ request }) => {
  const cleared = await rpc(request, finance, "approve_trade_order_payment", {
    p_idempotency_key: randomUUID(),
    p_order_id: orderId,
    p_reference: `API-B9-${randomUUID().slice(0, 8).toUpperCase()}`,
  });
  expect(cleared.status()).toBe(200);
  // the retailer is not the shop's owner
  expect((await fn(request, reseller, "trade-pickup-ready", { idempotency_key: randomUUID(), order_id: orderId })).status()).toBe(403);
  const ready = await fn(request, owner, "trade-pickup-ready", { idempotency_key: randomUUID(), order_id: orderId });
  expect(ready.status()).toBe(200);
  const body = await ready.json();
  expect(body.status).toBe("READY_FOR_PICKUP");
  // never the code; the order's reference (TR- and six hex characters) may be all digits
  const { reference: _ref, ...rest } = body as Record<string, unknown>;
  expect(JSON.stringify(rest)).not.toMatch(/\b\d{6}\b/);

  const db = openDb();
  try {
    await db`update public.trade_delivery_codes set code_hash = extensions.crypt(${CODE}, extensions.gen_salt('bf', 6))
              where order_id = ${orderId} and consumed_at is null and superseded_at is null`;
    const [c] = await db<{ n: number }[]>`select count(*)::int as n from public.shop_stock_credits where order_id = ${orderId}`;
    expect(c.n).toBe(0);
  } finally {
    await db.end();
  }
  const wrong = await fn(request, owner, "trade-delivery-confirm", { idempotency_key: randomUUID(), order_id: orderId, code: "000000" });
  expect(wrong.status()).toBe(422);
  const reseller_orders = await (await rpc(request, reseller, "get_reseller_orders")).json();
  expect(reseller_orders.orders.find((o: { order_id: string }) => o.order_id === orderId)).toMatchObject({
    stage: "READY_FOR_PICKUP",
    attribution_status: "PENDING",
  });
});

test("the right code hands it over: 100% wholesale credit plus 100 a unit, the attribution earned", async ({ request }) => {
  const ok = await fn(request, owner, "trade-delivery-confirm", { idempotency_key: randomUUID(), order_id: orderId, code: CODE });
  expect(ok.status()).toBe(200);
  const v = await (await rpc(request, owner, "get_shop_pickups")).json();
  const row = v.pickups.find((p: { order_id: string }) => p.order_id === orderId);
  expect(row).toMatchObject({ stage: "COMPLETED", credited: 12300 });
  const credit = v.credits.find((c: { shop_id: string }) => c.shop_id === SEED.ownedShopId);
  expect(Number(credit.available)).toBeGreaterThanOrEqual(12300);

  const ws = await (await rpc(request, dsa, "get_dsa_workspace")).json();
  expect(ws.orders.find((o: { order_id: string }) => o.order_id === orderId)).toMatchObject({ stage: "COMPLETED", attribution_status: "EARNED" });
});

test("roles hold: a DSA never reassigns, a shop owner has no DSA workspace, nobody writes the credit ledger", async ({ request }) => {
  const reassign = await rpc(request, dsa, "reassign_premise_retailer", {
    p_idempotency_key: randomUUID(),
    p_retailer_member_id: randomUUID(),
    p_dsa_member_id: randomUUID(),
  });
  expect(reassign.status()).toBe(403);
  expect((await rpc(request, owner, "get_dsa_workspace")).status()).toBe(403);
  expect((await rpc(request, reseller, "get_shop_pickups")).status()).toBe(403);
  const write = await request.post("/rest/v1/shop_stock_credits", {
    headers: headers(owner),
    data: { tenant_id: SEED.teafairTenantId, retail_shop_id: SEED.ownedShopId, kind: "HANDLING", amount: 1 },
  });
  expect([401, 403]).toContain(write.status());
  const existing = await rpc(request, dsa, "register_premise_retailer", {
    p_idempotency_key: randomUUID(),
    p_contact: SEED.users.shopOwner.email,
    p_premise_name: "Already a member",
    p_premise_kind: "SHOP",
    p_address: "1 Ojodu Road, Lagos",
  });
  expect(existing.status()).toBe(409);
});
