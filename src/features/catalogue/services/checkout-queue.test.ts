// B7: checkout through the offline queue. The order is queued with its key
// made at enqueue; offline nothing is sent, and on reconnect it is sent once
// with that key. (Monvelo's request behind it is tested in its own feature,
// monvelo/checkout/checkout.queue.test.ts.)
import { __resetEngineForTest, drainOnce, setQueueOnline, setSender } from "@/shared/network/queue/engine";
import { useQueueStore } from "@/shared/network/queue/queue-store";
import { SHOPS } from "../fixtures";
import { queueOrder } from "./catalogue-service";

jest.mock("expo-crypto", () => {
  let i = 0;
  return { randomUUID: () => `00000000-0000-4000-8000-${String(++i).padStart(12, "0")}` };
});

beforeEach(() => {
  __resetEngineForTest();
  useQueueStore.setState({ entries: [], session: { userId: "u1", tenantId: "t1" }, boundTo: "u-u1.t-t1" });
});

const lines = [
  { sku_code: "PURERIGIN-COCONUT-OIL-200ML", qty: 24 },
  { sku_code: "PURERIGIN-COCONUT-OIL-100ML", qty: 6 },
];

describe("checkout through the queue (B7)", () => {
  it("queues the order offline, then sends it once with the key made at enqueue", async () => {
    const sent: { op: string; key: string }[] = [];
    setSender(async (e) => {
      sent.push({ op: e.operation, key: e.id });
      return { ok: true, data: {} } as never;
    });
    setQueueOnline(false);
    const orderKey = queueOrder({ shop: SHOPS[0], lines, settlement: "TRANSFER_ON_DELIVERY", namesTerritory: false, totalWords: "₦111,000" });
    expect(await drainOnce()).toBe(0);
    expect(sent).toEqual([]);
    const entry = useQueueStore.getState().entries.find((e) => e.id === orderKey);
    expect(entry?.payload).toEqual({ p_shop_id: SHOPS[0].id, p_lines: lines, p_territory_id: null, p_settlement: "TRANSFER_ON_DELIVERY" });
    expect(entry?.label).toBe("Order for Adewale Provisions");

    setQueueOnline(true);
    await drainOnce();
    await drainOnce();
    expect(sent).toEqual([{ op: "place_trade_order", key: orderKey }]);
  });

  it("a ZSA names the shop's territory; an ASA does not", () => {
    const zsa = queueOrder({ shop: SHOPS[0], lines, settlement: "CASH_ON_DELIVERY", namesTerritory: true, totalWords: "" });
    const asa = queueOrder({ shop: SHOPS[0], lines, settlement: "CASH_ON_DELIVERY", namesTerritory: false, totalWords: "" });
    const by = (id: string) => useQueueStore.getState().entries.find((e) => e.id === id)?.payload;
    expect(by(zsa)?.p_territory_id).toBe(SHOPS[0].territory_id);
    expect(by(asa)?.p_territory_id).toBeNull();
  });

  it("refuses a fractional or empty order in the user's hands", () => {
    expect(() => queueOrder({ shop: SHOPS[0], lines: [{ sku_code: "X", qty: 1.5 }], settlement: "CASH_ON_DELIVERY", namesTerritory: false, totalWords: "" })).toThrow();
    expect(() => queueOrder({ shop: SHOPS[0], lines: [], settlement: "CASH_ON_DELIVERY", namesTerritory: false, totalWords: "" })).toThrow();
    expect(useQueueStore.getState().entries).toEqual([]);
  });
});
