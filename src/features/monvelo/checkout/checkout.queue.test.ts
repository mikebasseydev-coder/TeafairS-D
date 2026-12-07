// B7: the Monvelo request waits behind the order it finances, names it by
// the order's queue key, and is sent only after the order; if the order is
// refused, the request is never sent.
import { z } from "zod";
import { __resetEngineForTest, drainOnce, enqueue, setQueueOnline, setSender } from "@/shared/network/queue/engine";
import { useQueueStore } from "@/shared/network/queue/queue-store";
import { registerQueueable } from "@/shared/network/queue/registry";
import { queueMonveloRequest } from "./checkout-service";

jest.mock("expo-crypto", () => {
  let i = 0;
  return { randomUUID: () => `00000000-0000-4000-8000-${String(++i).padStart(12, "0")}` };
});

// a stand-in for the catalogue's order (that feature registers the real schema)
registerQueueable({ kind: "rpc", operation: "place_trade_order", schema: z.object({ p_shop_id: z.string() }) });

beforeEach(() => {
  __resetEngineForTest();
  useQueueStore.setState({ entries: [], session: { userId: "u1", tenantId: "t1" }, boundTo: "u-u1.t-t1" });
});

describe("the Monvelo request behind its order (B7)", () => {
  it("is sent after the order, naming the order's key", async () => {
    const sent: { op: string; payload: unknown }[] = [];
    setSender(async (e) => {
      sent.push({ op: e.operation, payload: e.payload });
      return { ok: true, data: {} } as never;
    });
    setQueueOnline(false);
    const orderKey = enqueue("place_trade_order", { p_shop_id: "s1" }, { label: "Order" });
    const mvKey = queueMonveloRequest(orderKey, "Adewale Provisions");
    expect(useQueueStore.getState().entries.find((e) => e.id === mvKey)?.dependsOn).toBe(orderKey);
    setQueueOnline(true);
    for (let i = 0; i < 4 && sent.length < 2; i++) await drainOnce();
    expect(sent).toEqual([
      { op: "place_trade_order", payload: { p_shop_id: "s1" } },
      { op: "request_monvelo_financing_for_order", payload: { p_order_key: orderKey } },
    ]);
  });

  it("is never sent when the order is refused", async () => {
    const sent: string[] = [];
    setSender(async (e) => {
      sent.push(e.operation);
      return { ok: false, error: { code: "TF001", http: 409, message: "insufficient stock", details: null, class: "business", terminal: true } } as never;
    });
    const orderKey = enqueue("place_trade_order", { p_shop_id: "s1" }, { label: "Order" });
    queueMonveloRequest(orderKey, "Adewale Provisions");
    for (let i = 0; i < 3; i++) await drainOnce();
    expect(sent).toEqual(["place_trade_order"]);
  });
});
