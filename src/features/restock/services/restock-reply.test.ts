import { ACTIVE_FIXTURE, EMPTY_RESTOCK_FIXTURE, RESTOCK_FIXTURE } from "../fixtures";
import { day, naira, qty, readAgo, updatedAgo } from "@/shared/format";
import { parseActive, parseRestock } from "./restock-reply";

describe("parseActive (B4d)", () => {
  it("parses the active orders whole", () => {
    const v = parseActive(ACTIVE_FIXTURE);
    expect(v.shops).toBe(2);
    expect(v.active?.count).toBe(4);
    expect(v.active?.orders.map((o) => o.stage)).toEqual(["IN_TRANSIT", "PAID", "PENDING"]);
  });

  it("an unknown stage fails the slice, not the shops", () => {
    const v = parseActive({ ...ACTIVE_FIXTURE, active: { count: 1, orders: [{ ...ACTIVE_FIXTURE.active.orders[0], stage: "LOST" }] } });
    expect(v.active).toBeNull();
    expect(v.shops).toBe(2);
  });

  it("keeps nothing the reply did not ask for (NDPA)", () => {
    const v = parseActive({
      ...ACTIVE_FIXTURE,
      active: { count: 1, orders: [{ ...ACTIVE_FIXTURE.active.orders[0], customer_name: "Mama Secret", customer_phone: "+2348000000000" }] },
      shop_name: "Secret Shop",
    });
    expect(JSON.stringify(v)).not.toMatch(/Secret|\+234/);
  });

  it("is safe on nothing at all", () => {
    expect(Object.values(parseActive(null)).every((x) => x === null)).toBe(true);
  });
});

describe("parseRestock (B4d)", () => {
  it("parses buy again and invoices", () => {
    const v = parseRestock(RESTOCK_FIXTURE);
    expect(v.buy_again?.[0]).toEqual(RESTOCK_FIXTURE.buy_again[0]);
    expect(v.invoices?.map((i) => i.paid)).toEqual([true, false]);
    expect(v.generated_at).toBe("2026-12-04T09:00:00Z");
  });

  it("a malformed list fails its own tile only", () => {
    const v = parseRestock({ ...RESTOCK_FIXTURE, buy_again: "broken" });
    expect(v.buy_again).toBeNull();
    expect(v.invoices).toHaveLength(2);
  });

  it("no shop: empty lists, not errors", () => {
    const v = parseRestock(EMPTY_RESTOCK_FIXTURE);
    expect(v.buy_again).toEqual([]);
    expect(v.invoices).toEqual([]);
    expect(v.shops).toBe(0);
  });

  it("never keeps a code or a hash a reply might carry", () => {
    const v = parseRestock({ ...RESTOCK_FIXTURE, delivery_code: "123456", code_hash: "$2a$10$abc" });
    expect(JSON.stringify(v)).not.toMatch(/123456|\$2a\$/);
  });
});

describe("restock words", () => {
  it("money, quantities and dates", () => {
    expect(naira("135500.00")).toBe("₦135,500");
    expect(qty("1200")).toBe("1,200");
    expect(qty("2.5")).toBe("2.5");
    expect(day("2026-12-03")).toBe("3 Dec");
  });
  it("a live read says read; the cached read says updated", () => {
    expect(readAgo(0, 2_000)).toBe("Read just now");
    expect(updatedAgo(0, 40_000)).toBe("Updated 40 s ago");
    expect(updatedAgo(0, 125_000)).toBe("Updated 2 min ago");
  });
});
