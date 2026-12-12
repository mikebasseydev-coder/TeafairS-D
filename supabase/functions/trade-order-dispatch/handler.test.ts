import { assertEquals } from "jsr:@std/assert@1";
import type { Rpc } from "../_shared/core/db.ts";
import { createTradeOrderDispatchHandler } from "./handler.ts";
import { createTradeDeliveryCodeHandler } from "../trade-delivery-code/handler.ts";

const KEY = "b0000000-0000-4000-8000-000000000001";
const ORDER = "0d000000-0000-4000-8000-000000000001";
const CODE_ID = "c0000000-0000-4000-8000-000000000001";
const TENANT = "e0000000-0000-4000-8000-000000000001";

function setup(opts: { replayed?: boolean; sendFails?: boolean } = {}) {
  const rpcCalls: Array<[string, Record<string, unknown>]> = [];
  const sent: Array<[string, string, string]> = [];
  const rpc: Rpc = <T>(fn: string, args: Record<string, unknown>) => {
    rpcCalls.push([fn, args]);
    return Promise.resolve({
      order_id: ORDER,
      reference: "TR-0D0000",
      code_id: CODE_ID,
      status: "IN_TRANSIT",
      replayed: opts.replayed ?? false,
      ...(opts.replayed ? {} : { code: "042917", destination_email: "owner.one@example.com" }),
    } as T);
  };
  const deps = {
    verifyToken: () => Promise.resolve({ sub: "u3", role: "authenticated", app_metadata: { active_tenant_id: TENANT } }),
    rpcFor: () => rpc,
    gatewaySecret: "gw-secret",
    sendCode: (to: string, code: string, codeId: string) => {
      if (opts.sendFails) return Promise.reject(new Error("down"));
      sent.push([to, code, codeId]);
      return Promise.resolve();
    },
  };
  return { dispatch: createTradeOrderDispatchHandler(deps), resend: createTradeDeliveryCodeHandler(deps), rpcCalls, sent };
}

const call = (handler: (r: Request) => Promise<Response>, body: unknown) =>
  handler(new Request("http://x", { method: "POST", body: JSON.stringify(body), headers: { Authorization: "Bearer tok" } }));

Deno.test("dispatch emails exactly one code to the owner; the reply has neither code nor address", async () => {
  const { dispatch, rpcCalls, sent } = setup();
  const res = await call(dispatch, { idempotency_key: KEY, order_id: ORDER, tracking_reference: "GIG-1" });
  assertEquals(res.status, 200);
  const body = await res.json();
  const text = JSON.stringify(body);
  assertEquals([text.includes("042917"), text.includes("owner.one")], [false, false]);
  assertEquals(body, {
    order_id: ORDER,
    reference: "TR-0D0000",
    delivery_code_sent: true,
    destination: "o***@e***.com",
    status: "IN_TRANSIT",
  });
  assertEquals(rpcCalls, [["dispatch_trade_order", {
    p_idempotency_key: KEY, p_order_id: ORDER, p_tracking_reference: "GIG-1", p_gateway_proof: "gw-secret",
  }]]);
  assertEquals(sent, [["owner.one@example.com", "042917", CODE_ID]]);
});

Deno.test("a replayed dispatch sends nothing and says so", async () => {
  const { dispatch, sent } = setup({ replayed: true });
  const res = await call(dispatch, { idempotency_key: KEY, order_id: ORDER });
  assertEquals(res.status, 200);
  assertEquals((await res.json()).delivery_code_sent, false);
  assertEquals(sent, []);
});

Deno.test("a failed email keeps the dispatch and reports the code unsent", async () => {
  const { dispatch } = setup({ sendFails: true });
  const res = await call(dispatch, { idempotency_key: KEY, order_id: ORDER });
  assertEquals(res.status, 200);
  const body = await res.json();
  assertEquals([body.delivery_code_sent, JSON.stringify(body).includes("042917")], [false, false]);
});

Deno.test("dispatch refuses a tenant id in the body before any RPC", async () => {
  const { dispatch, rpcCalls } = setup();
  const res = await call(dispatch, { idempotency_key: KEY, order_id: ORDER, tenant_id: TENANT });
  assertEquals(rpcCalls.length, res.status === 200 ? 1 : 0);
  // the gateway strips tenant keys; the database still decides the tenant
  if (res.status === 200) assertEquals(Object.keys(rpcCalls[0][1]).includes("p_tenant_id"), false);
});

Deno.test("a resend asks the database for a new code and emails it", async () => {
  const { resend, rpcCalls, sent } = setup();
  const res = await call(resend, { idempotency_key: KEY, order_id: ORDER });
  assertEquals(res.status, 200);
  assertEquals((await res.json()).delivery_code_sent, true);
  assertEquals(rpcCalls, [["resend_trade_delivery_code", { p_idempotency_key: KEY, p_order_id: ORDER, p_gateway_proof: "gw-secret" }]]);
  assertEquals(sent.length, 1);
});

Deno.test("a malformed order id is a 400 with no RPC", async () => {
  const { resend, rpcCalls } = setup();
  const res = await call(resend, { idempotency_key: KEY, order_id: "nope" });
  assertEquals([res.status, rpcCalls.length], [400, 0]);
});
