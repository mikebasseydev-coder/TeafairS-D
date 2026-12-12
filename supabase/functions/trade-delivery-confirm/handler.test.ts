import { assertEquals } from "jsr:@std/assert@1";
import type { Rpc } from "../_shared/core/db.ts";
import { createTradeDeliveryConfirmHandler } from "./handler.ts";

const KEY = "b0000000-0000-4000-8000-000000000001";
const ORDER = "0d000000-0000-4000-8000-000000000001";
const TENANT = "e0000000-0000-4000-8000-000000000001";

function setup(reply: Record<string, unknown>) {
  const rpcCalls: Array<[string, Record<string, unknown>]> = [];
  const rpc: Rpc = <T>(fn: string, args: Record<string, unknown>) => {
    rpcCalls.push([fn, args]);
    return Promise.resolve(reply as T);
  };
  const handler = createTradeDeliveryConfirmHandler({
    verifyToken: () => Promise.resolve({ sub: "u3", role: "authenticated", app_metadata: { active_tenant_id: TENANT } }),
    rpcFor: () => rpc,
  });
  return { handler, rpcCalls };
}

const call = (handler: (r: Request) => Promise<Response>, body: unknown) =>
  handler(new Request("http://x", { method: "POST", body: JSON.stringify(body), headers: { Authorization: "Bearer tok" } }));

Deno.test("the right code delivers the order", async () => {
  const { handler, rpcCalls } = setup({ confirmed: true });
  const res = await call(handler, { idempotency_key: KEY, order_id: ORDER, code: "042917" });
  assertEquals(res.status, 200);
  assertEquals(await res.json(), { order_id: ORDER, confirmed: true });
  assertEquals(rpcCalls, [["confirm_trade_delivery", { p_idempotency_key: KEY, p_order_id: ORDER, p_code: "042917" }]]);
});

Deno.test("a wrong code is 422 WRONG_CODE with the tries left", async () => {
  const { handler } = setup({ confirmed: false, reason: "INVALID", attempts_remaining: 3 });
  const res = await call(handler, { idempotency_key: KEY, order_id: ORDER, code: "000000" });
  const body = await res.json();
  assertEquals([res.status, body.error.code, body.error.details], [422, "WRONG_CODE", { attempts_remaining: 3 }]);
});

Deno.test("a locked code is 422 LOCKED with when it opens", async () => {
  const until = "2026-12-12T13:00:00+00:00";
  const { handler } = setup({ confirmed: false, reason: "LOCKED", locked_until: until });
  const res = await call(handler, { idempotency_key: KEY, order_id: ORDER, code: "000000" });
  const body = await res.json();
  assertEquals([res.status, body.error.code, body.error.details], [422, "LOCKED", { locked_until: until }]);
});

Deno.test("a code that is not six digits never reaches the database", async () => {
  const { handler, rpcCalls } = setup({ confirmed: true });
  const res = await call(handler, { idempotency_key: KEY, order_id: ORDER, code: "1234" });
  assertEquals([res.status, rpcCalls.length], [400, 0]);
});
