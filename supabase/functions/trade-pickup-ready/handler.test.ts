import { assertEquals } from "jsr:@std/assert@1";
import type { Rpc } from "../_shared/core/db.ts";
import type { CodePurpose } from "../_shared/trade/code-email.ts";
import { createTradePickupReadyHandler } from "./handler.ts";

const KEY = "b0000000-0000-4000-8000-000000000001";
const ORDER = "0d000000-0000-4000-8000-000000000009";
const CODE_ID = "c0000000-0000-4000-8000-000000000009";
const TENANT = "e0000000-0000-4000-8000-000000000001";

function setup(opts: { replayed?: boolean } = {}) {
  const rpcCalls: Array<[string, Record<string, unknown>]> = [];
  const sent: Array<[string, string, string, CodePurpose | undefined]> = [];
  const rpc: Rpc = <T>(fn: string, args: Record<string, unknown>) => {
    rpcCalls.push([fn, args]);
    return Promise.resolve({
      order_id: ORDER,
      reference: "TR-0D0000",
      code_id: CODE_ID,
      status: "IN_TRANSIT",
      replayed: opts.replayed ?? false,
      ...(opts.replayed ? {} : { code: "315264", destination_email: "retailer@example.com", code_purpose: "PICKUP" }),
    } as T);
  };
  const handler = createTradePickupReadyHandler({
    verifyToken: () => Promise.resolve({ sub: "u7", role: "authenticated", app_metadata: { active_tenant_id: TENANT } }),
    rpcFor: () => rpc,
    gatewaySecret: "gw-secret",
    sendCode: (to, code, codeId, purpose) => {
      sent.push([to, code, codeId, purpose]);
      return Promise.resolve();
    },
  });
  return { handler, rpcCalls, sent };
}

const call = (handler: (r: Request) => Promise<Response>, body: unknown) =>
  handler(new Request("http://x", { method: "POST", body: JSON.stringify(body), headers: { Authorization: "Bearer tok" } }));

Deno.test("ready for pickup emails the collector's code worded for a pickup; the reply has neither code nor address", async () => {
  const { handler, rpcCalls, sent } = setup();
  const res = await call(handler, { idempotency_key: KEY, order_id: ORDER });
  assertEquals(res.status, 200);
  const body = await res.json();
  assertEquals([JSON.stringify(body).includes("315264"), JSON.stringify(body).includes("retailer@")], [false, false]);
  assertEquals(body, {
    order_id: ORDER,
    reference: "TR-0D0000",
    delivery_code_sent: true,
    destination: "r***@e***.com",
    status: "READY_FOR_PICKUP",
  });
  assertEquals(rpcCalls, [["ready_shop_pickup", { p_idempotency_key: KEY, p_order_id: ORDER, p_gateway_proof: "gw-secret" }]]);
  assertEquals(sent, [["retailer@example.com", "315264", CODE_ID, "PICKUP"]]);
});

Deno.test("a replayed handover sends nothing", async () => {
  const { handler, sent } = setup({ replayed: true });
  const res = await call(handler, { idempotency_key: KEY, order_id: ORDER });
  assertEquals([(await res.json()).delivery_code_sent, sent.length], [false, 0]);
});

Deno.test("a malformed order id is a 400 with no RPC", async () => {
  const { handler, rpcCalls } = setup();
  const res = await call(handler, { idempotency_key: KEY, order_id: "nope" });
  assertEquals([res.status, rpcCalls.length], [400, 0]);
});
