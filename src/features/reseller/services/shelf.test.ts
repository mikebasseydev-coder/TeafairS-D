// B9, Redmi 1.7: Book Order shows the live shelf, else the copy saved on
// this phone for the same tenant; the order still queues offline and is sent
// once, with the key made at enqueue, when the phone is back online.
import { __resetEngineForTest, drainOnce, setQueueOnline, setSender } from "@/shared/network/queue/engine";
import { useQueueStore } from "@/shared/network/queue/queue-store";
import { registeredResets } from "@/shared/storage/reset-registry";
import type { PremiseCatalogue } from "./reseller-reply";
import { queuePremiseOrder } from "./reseller-service";
import { pickShelf } from "./shelf";
import { useShelfStore } from "../store/shelf-store";

jest.mock("expo-crypto", () => {
  let i = 0;
  return { randomUUID: () => `00000000-0000-4000-8000-${String(++i).padStart(12, "0")}` };
});

const SHELF = { items: [], shops: [], depot: null, warehouse: null, settlements: ["BANK_TRANSFER"] } as unknown as PremiseCatalogue;
const OTHER = { ...SHELF, depot: "Ojodu Stockist Depot" } as unknown as PremiseCatalogue;

describe("which shelf Book Order shows", () => {
  it("the live read first", () => {
    expect(pickShelf(SHELF, { key: "premise-catalogue:t1", value: OTHER, savedAt: 5 }, "premise-catalogue:t1")).toEqual({ catalogue: SHELF, source: "live", savedAt: null });
  });
  it("offline: the saved copy of the same tenant, with its time", () => {
    expect(pickShelf(null, { key: "premise-catalogue:t1", value: OTHER, savedAt: 5 }, "premise-catalogue:t1")).toEqual({ catalogue: OTHER, source: "saved", savedAt: 5 });
  });
  it("never another tenant's copy, and nothing before a first read", () => {
    expect(pickShelf(null, { key: "premise-catalogue:t2", value: OTHER, savedAt: 5 }, "premise-catalogue:t1").catalogue).toBeNull();
    expect(pickShelf(null, null, "premise-catalogue:t1").catalogue).toBeNull();
    expect(pickShelf(null, { key: "premise-catalogue:t1", value: OTHER, savedAt: 5 }, null).catalogue).toBeNull();
  });
  it("the shelf store is cleared on a tenant reset", () => {
    expect(registeredResets("tenant")).toContain("reseller.shelf");
    useShelfStore.getState().save("premise-catalogue:t1", SHELF, 1);
    expect(useShelfStore.getState().shelf?.key).toBe("premise-catalogue:t1");
  });
});

describe("a premise order through the queue (Redmi 1.7)", () => {
  beforeEach(() => {
    __resetEngineForTest();
    useQueueStore.setState({ entries: [], session: { userId: "u1", tenantId: "t1" }, boundTo: "u-u1.t-t1" });
  });

  it.each(["SHOP_PICKUP", "STOCKIST_PICKUP", "DIRECT_DISPATCH"] as const)("%s queues in Airplane Mode and is sent once on reconnect", async (mode) => {
    const sent: { op: string; key: string; payload: unknown }[] = [];
    setSender(async (e) => {
      sent.push({ op: e.operation, key: e.id, payload: e.payload });
      return { ok: true, data: {} } as never;
    });
    setQueueOnline(false);
    const shopId = "11111111-1111-4111-8111-111111111111";
    const lines = [{ sku_code: "PURERIGIN-COCONUT-OIL-200ML", qty: 3 }];
    const key = queuePremiseOrder({ lines, mode, shopId, totalWords: "₦12,000" });
    expect(await drainOnce()).toBe(0);
    expect(sent).toEqual([]);
    expect(useQueueStore.getState().entries.find((e) => e.id === key)?.status).toBe("PENDING");

    setQueueOnline(true);
    await drainOnce();
    await drainOnce();
    expect(sent).toEqual([
      { op: "place_premise_order", key, payload: { p_lines: lines, p_mode: mode, p_shop_id: mode === "SHOP_PICKUP" ? shopId : null, p_settlement: "BANK_TRANSFER" } },
    ]);
  });

  it("refuses an empty order in the user's hands", () => {
    expect(() => queuePremiseOrder({ lines: [], mode: "DIRECT_DISPATCH", shopId: null, totalWords: "" })).toThrow();
    expect(useQueueStore.getState().entries).toEqual([]);
  });
});
