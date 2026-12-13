import { normaliseReference, parseTransfers, referenceRefusal } from "./finance-reply";

describe("Finance's transfers to clear (B8c)", () => {
  it("parses the list; totals become text", () => {
    const v = parseTransfers({
      to_clear: [
        {
          order_id: "0d000000-0000-4000-8000-000000000001", reference: "TR-0D0001", shop_name: "Bisi Ogunleye Stores", territory: "Omole-Agidingbi",
          warehouse: "Omole Regional Warehouse", total_amount: 12000, placed_at: "2026-12-13T08:00:00+00:00", placed_by: "Tunde", can_clear: true, hold_until: null,
        },
      ],
      cleared_today: [],
    });
    expect(v.to_clear[0].total_amount).toBe("12000");
  });

  it("the reference is kept as the database keeps it", () => {
    expect(normaliseReference("  gtb   ref-001 ")).toBe("GTB REF-001");
  });

  it("refuses what the database would refuse", () => {
    expect(referenceRefusal("ab")).not.toBeNull();
    expect(referenceRefusal("GTB+REF")).not.toBeNull();
    expect(referenceRefusal("gtb/2026/0001")).toBeNull();
  });
});
