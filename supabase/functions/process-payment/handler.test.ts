import { assert, assertEquals } from "jsr:@std/assert@1";
import type { Rpc } from "../_shared/core/db.ts";
import type { VerifiedTransaction, VerifyTransaction } from "../_shared/payments/paystack.ts";
import type { ListRefunds } from "../_shared/payments/paystack-refunds.ts";
import { createProcessPaymentHandler } from "./handler.ts";
import { createMemoryRedisAdapter, createRedisClient, type RedisClient, redisKeys } from "../_shared/cache/redis.ts";

const SECRET = "sk_test_secret";
const DASH_TENANT = "7eaf0000-0000-4000-8000-000000000001";
const NOW = new Date("2026-10-07T12:00:00Z");

async function sign(body: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(SECRET), { name: "HMAC", hash: "SHA-512" }, false, ["sign"]);
  const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body));
  return Array.from(new Uint8Array(mac), (b) => b.toString(16).padStart(2, "0")).join("");
}

function setup(opts: { verify?: VerifyTransaction; rpcResult?: unknown; rpcThrows?: boolean; redis?: RedisClient } = {}) {
  const rpcCalls: Array<[string, Record<string, unknown>]> = [];
  const verifyCalls: string[] = [];
  const rpc: Rpc = <T>(fn: string, args: Record<string, unknown>) => {
    rpcCalls.push([fn, args]);
    if (fn === "dashboard_cache_tenants") return Promise.resolve([DASH_TENANT] as T);
    if (opts.rpcThrows) return Promise.reject(new Error("db down"));
    return Promise.resolve((opts.rpcResult ?? { outcome: "updated" }) as T);
  };
  const verified: VerifiedTransaction = { status: "success", reference: "ref_1", amountMinor: 250000, currency: "NGN", transactionId: "9", split: null, raw: { id: 9 } };
  const verifyTransaction: VerifyTransaction = opts.verify ?? ((ref) => {
    verifyCalls.push(ref);
    return Promise.resolve(verified);
  });
  const listCalls: Array<{ reference?: string }> = [];
  const listRefunds: ListRefunds = (q) => {
    listCalls.push(q);
    return Promise.resolve([{ id: "747680", transactionReference: null, amountMinor: 5000, currency: "NGN", status: "processed", raw: { id: 747680 } }]);
  };
  const handler = createProcessPaymentHandler({ secretKey: SECRET, verifyTransaction, listRefunds, rpc, now: () => NOW, redis: opts.redis });
  return { handler, rpcCalls, verifyCalls, listCalls };
}

async function deliver(handler: (r: Request) => Promise<Response>, payload: unknown, signature?: string) {
  const body = JSON.stringify(payload);
  return handler(new Request("http://x", {
    method: "POST",
    body,
    headers: { "x-paystack-signature": signature ?? await sign(body) },
  }));
}

const fresh = { event: "charge.success", data: { reference: "ref_1", amount: 1, currency: "XXX", paid_at: "2026-10-07T11:59:00Z" } };

Deno.test("a bad signature is 401 and touches nothing", async () => {
  const { handler, rpcCalls, verifyCalls } = setup();
  const res = await deliver(handler, fresh, "00");
  assertEquals(res.status, 401);
  assertEquals([rpcCalls.length, verifyCalls.length], [0, 0]);
});

Deno.test("events other than charge.success are acknowledged and ignored", async () => {
  const { handler, rpcCalls, verifyCalls } = setup();
  const res = await deliver(handler, { event: "transfer.success", data: { reference: "t" } });
  assertEquals([res.status, (await res.json()).outcome], [200, "ignored"]);
  assertEquals([rpcCalls.length, verifyCalls.length], [0, 0]);
});

Deno.test("a stale event is acknowledged, audited, and never verified or applied", async () => {
  const { handler, rpcCalls, verifyCalls } = setup();
  const stale = { ...fresh, data: { ...fresh.data, paid_at: "2026-10-07T11:50:00Z" } };
  const res = await deliver(handler, stale);
  assertEquals([res.status, (await res.json()).outcome], [200, "stale"]);
  assertEquals(verifyCalls, []);
  assertEquals(rpcCalls, [["record_stale_paystack_webhook",
    { p_event: "charge.success", p_reference: "ref_1", p_event_time: "2026-10-07T11:50:00.000Z" }]]);
});

Deno.test("a fresh event settles with the Verify API's values, not the webhook's", async () => {
  const { handler, rpcCalls, verifyCalls } = setup();
  const res = await deliver(handler, fresh);
  assertEquals([res.status, (await res.json()).outcome], [200, "updated"]);
  assertEquals(verifyCalls, ["ref_1"]);
  assertEquals(rpcCalls, [["settle_paystack_payment", {
    p_event: "charge.success", p_reference: "ref_1", p_status: "success",
    p_amount_minor: 250000, p_currency: "NGN", p_verified: { id: 9 },
    p_transaction_id: "9", p_split_subaccount: null, p_split_share_minor: null,
  }]]);
});

Deno.test("a Verify API outage is a 500, so Paystack retries", async () => {
  const { handler, rpcCalls } = setup({ verify: () => Promise.reject(new Error("timeout")) });
  const res = await deliver(handler, fresh);
  assertEquals(res.status, 500);
  assertEquals(rpcCalls.length, 0);
});

Deno.test("a Verify API answer for a different reference is refused", async () => {
  const { handler, rpcCalls } = setup({
    verify: () => Promise.resolve({ status: "success", reference: "other", amountMinor: 1, currency: "NGN", transactionId: "1", split: null, raw: {} }),
  });
  const res = await deliver(handler, fresh);
  assertEquals([res.status, (await res.json()).error.code], [502, "PAYSTACK_MISMATCH"]);
  assertEquals(rpcCalls.length, 0);
});

Deno.test("a signed body that is not JSON is acknowledged and ignored", async () => {
  const { handler, rpcCalls } = setup();
  const body = "not json";
  const res = await handler(new Request("http://x", { method: "POST", body, headers: { "x-paystack-signature": await sign(body) } }));
  assertEquals([res.status, rpcCalls.length], [200, 0]);
});

const refundEvent = { event: "refund.processed", data: { transaction_reference: "TFW-1", status: "processed" } };

Deno.test("refund.processed re-reads refunds by reference and applies them", async () => {
  const { handler, rpcCalls, listCalls } = setup({ rpcResult: { outcome: "refunded" } });
  const res = await deliver(handler, { ...refundEvent, data: { ...refundEvent.data, created_at: "2026-10-07T11:59:00Z" } });
  assertEquals([res.status, (await res.json()).outcome], [200, "refunded"]);
  assertEquals(listCalls, [{ reference: "TFW-1" }]);
  assertEquals(rpcCalls.length, 1);
  assertEquals(rpcCalls[0][0], "apply_paystack_refund");
  assertEquals(rpcCalls[0][1].p_refund_id, "747680");
  assertEquals(rpcCalls[0][1].p_transaction_reference, "TFW-1");
  assertEquals(rpcCalls[0][1].p_source, "webhook");
});

Deno.test("refund.processed returns 502 when a refund fails to apply", async () => {
  const { handler } = setup({ rpcThrows: true });
  const res = await deliver(handler, refundEvent);
  assertEquals(res.status, 502);
  assertEquals((await res.json()).error.code, "REFUND_APPLY_FAILED");
});

Deno.test("refund.processed has no replay window", async () => {
  const { handler, rpcCalls } = setup({ rpcResult: { outcome: "refunded" } });
  const res = await deliver(handler, refundEvent);
  assertEquals((await res.json()).outcome, "refunded");
  assertEquals(rpcCalls.length, 1);
});

Deno.test("refund.processed with a bad signature is 401", async () => {
  const { handler, rpcCalls, listCalls } = setup();
  const res = await deliver(handler, refundEvent, "00");
  assertEquals(res.status, 401);
  assertEquals([rpcCalls.length, listCalls.length], [0, 0]);
});

Deno.test("refund.processed without transaction_reference is ignored", async () => {
  const { handler, listCalls } = setup();
  const res = await deliver(handler, { event: "refund.processed", data: {} });
  assertEquals([res.status, (await res.json()).outcome, listCalls.length], [200, "ignored", 0]);
});

// ── the Redis lock idem:paystack:{reference} (an optimisation; the RPC decides) ──
// the settlement RPCs only, not the B4a dashboard-cache lookup that follows them
const settling = (calls: Array<[string, unknown]>) => calls.filter((c) => c[0] !== "dashboard_cache_tenants").length;

const memoryRedis = () => createRedisClient(createMemoryRedisAdapter(), { warn: () => {} });

Deno.test("a duplicate delivery after settlement is acknowledged without Verify or the RPC", async () => {
  const redis = memoryRedis();
  const { handler, rpcCalls, verifyCalls } = setup({ redis });
  assertEquals((await deliver(handler, fresh)).status, 200);
  const again = await deliver(handler, fresh);
  assertEquals([again.status, (await again.json()).outcome], [200, "duplicate"]);
  assertEquals([verifyCalls.length, settling(rpcCalls)], [1, 1]);
});

Deno.test("a duplicate while the first delivery is still running is 409, so Paystack retries later", async () => {
  const redis = memoryRedis();
  await redis.acquireIdempotencyLock(redisKeys.idempotencyPaystack("ref_1"), 60);
  const { handler, rpcCalls, verifyCalls } = setup({ redis });
  const res = await deliver(handler, fresh);
  assertEquals(res.status, 409);
  assertEquals([verifyCalls.length, rpcCalls.length], [0, 0]);
});

Deno.test("a failed settlement frees the lock, so Paystack's retry runs at once", async () => {
  const redis = memoryRedis();
  const failing = setup({ redis, rpcThrows: true });
  assert((await deliver(failing.handler, fresh)).status >= 500);
  const retry = setup({ redis });
  const res = await deliver(retry.handler, fresh);
  assertEquals([res.status, (await res.json()).outcome], [200, "updated"]);
  assertEquals(settling(retry.rpcCalls), 1);
});

Deno.test("Redis down: the webhook settles exactly as without it", async () => {
  const down = createRedisClient({
    get: () => Promise.reject(new Error("down")), set: () => Promise.reject(new Error("down")),
    del: () => Promise.reject(new Error("down")), incrWindow: () => Promise.reject(new Error("down")),
    indexAdd: () => Promise.reject(new Error("down")), indexMembers: () => Promise.reject(new Error("down")),
  }, { warn: () => {} });
  const { handler, rpcCalls } = setup({ redis: down });
  for (let i = 0; i < 2; i++) assertEquals((await deliver(handler, fresh)).status, 200);
  assertEquals(settling(rpcCalls), 2); // the RPC's at-most-once rule handles the second
});

Deno.test("refund events and stale events take no lock", async () => {
  const adapter = createMemoryRedisAdapter();
  const { handler } = setup({ redis: createRedisClient(adapter, { warn: () => {} }) });
  await deliver(handler, { event: "refund.processed", data: { transaction_reference: "ref_1" } });
  await deliver(handler, { ...fresh, data: { ...fresh.data, paid_at: "2026-10-07T11:50:00Z" } });
  assertEquals(adapter.keys(), []);
});

// B4a: the tenant's 60 s dashboard cache is cleared only after a committed write
async function cachedDashboard() {
  const adapter = createMemoryRedisAdapter();
  const redis = createRedisClient(adapter, { warn: () => {} });
  const key = redisKeys.dashboard(DASH_TENANT, "20000000-0000-0000-0000-000000000003", "TM", "today");
  await redis.setCachedJson(key, { generated_at: "x" });
  return { redis, cached: () => adapter.keys().includes(key) };
}

Deno.test("a settled charge clears the tenant's dashboard cache, looked up by the reference", async () => {
  const { redis, cached } = await cachedDashboard();
  const { handler, rpcCalls } = setup({ redis });
  assertEquals((await deliver(handler, fresh)).status, 200);
  assertEquals(cached(), false);
  assertEquals(rpcCalls.at(-1), ["dashboard_cache_tenants", { p_order_id: null, p_paystack_reference: "ref_1" }]);
});

Deno.test("a failed settlement leaves the dashboard cache alone", async () => {
  const { redis, cached } = await cachedDashboard();
  const { handler, rpcCalls } = setup({ redis, rpcThrows: true });
  assert((await deliver(handler, fresh)).status >= 500);
  assertEquals(cached(), true);
  assertEquals(rpcCalls.some((c) => c[0] === "dashboard_cache_tenants"), false);
});

Deno.test("an applied refund clears the dashboard cache; none applied does not", async () => {
  const applied = await cachedDashboard();
  const a = setup({ redis: applied.redis, rpcResult: { outcome: "refunded" } });
  await deliver(a.handler, { event: "refund.processed", data: { transaction_reference: "TFW-1" } });
  assertEquals(applied.cached(), false);

  const none = await cachedDashboard();
  const b = setup({ redis: none.redis, rpcResult: { outcome: "already_refunded" } });
  await deliver(b.handler, { event: "refund.processed", data: { transaction_reference: "TFW-1" } });
  assertEquals(none.cached(), true);
});
