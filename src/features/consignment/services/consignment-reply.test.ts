import { addDays, consignmentRefusal, depotValue, feeWords, lagosDate, noteRefusal, parseCob, parseInventory, percentWords, varianceWords } from "./consignment-reply";

const SLA = {
  sla_id: "5a000000-0000-4000-8000-000000000001",
  starts_on: "2026-12-07",
  shrinkage_tolerance_bps: 50,
  handling_fee_kind: "PER_UNIT",
  handling_fee_per_unit: 100,
  handling_fee_bps: null,
};
const DEPOT = {
  warehouse_id: "d0000000-0000-4000-8000-000000000001",
  name: "Ojodu Stockist Depot",
  territory: "Ojodu-Berger",
  stockist: "Halima Yusuf",
  stockist_active: true,
  sla: SLA,
  items: [
    { sku_code: "PURERIGIN-COCONUT-OIL-200ML", product_name: "Purerigin Coconut Oil", size_label: "200ml", on_hand: "119.000",
      reserved: "24.000", available: "95.000", in_transit: "0", unit_value: "4000.00", stock_value: "476000.00",
      last_movement_at: "2026-12-13T11:00:00+00:00" },
    { sku_code: "PURERIGIN-COCONUT-OIL-100ML", product_name: "Purerigin Coconut Oil", size_label: "100ml", on_hand: 18,
      reserved: 0, available: 18, in_transit: 0, unit_value: 2500, stock_value: 45000, last_movement_at: null },
  ],
};
const RELEASE = {
  order_id: "0d000000-0000-4000-8000-000000000001",
  reference: "TR-0D0000",
  shop_name: "Funke Akande Provisions",
  territory: "Ojodu-Berger",
  depot: "Ojodu Stockist Depot",
  warehouse_id: DEPOT.warehouse_id,
  total_amount: 24000,
  units: "6.000",
  placed_at: "2026-12-14T08:00:00+00:00",
  stage: "AWAITING_RELEASE",
  cleared_at: "2026-12-14T09:00:00+00:00",
  transfer_reference: "SEED-GTB-0D000000",
  can_release: true,
};
const REC = {
  reconciliation_id: "c0b00000-0000-4000-8000-000000000001",
  status: "VARIANCE_DETECTED",
  provisional: false,
  opening_units: "120.000", inbound_units: 0, closing_units: 119, net_outbound_units: 1, dispatched_units: 0,
  delivered_units: 0, in_transit_units: 0, reserved_units: 24, transfers_out_units: 0, shrinkage_units: 1,
  shrinkage_value: "4000.00", shrinkage_tolerance_units: "0.600", unapproved_units: 0, released_units: 12,
  dispatched_value: "0.00", cleared_credit: "0.00", credit_variance: "0.00", cleared_credits_today: "48000.00",
  awaiting_dispatch_value: "48000.00", handling_fees: "0.00",
  variances: ["SHRINKAGE_OVER_TOLERANCE", "SOMETHING_NEWER"],
  computed_at: "2026-12-13T23:20:00+00:00",
  signed_off_at: null, signed_off_by: null, sign_off_note: null,
  can_sign_off: true,
  lines: [{ sku_code: "PURERIGIN-COCONUT-OIL-200ML", product_name: "Purerigin Coconut Oil", size_label: "200ml",
            unit_value: "4000.00", opening_units: 120, inbound_units: 0, closing_units: 119, net_outbound_units: 1,
            dispatched_units: 0, delivered_units: 0, in_transit_units: 0, reserved_units: 24, transfers_out_units: 0,
            shrinkage_units: 1, unapproved_units: 0 }],
};

describe("the consignment reads (B8d)", () => {
  it("parses the LM's depot stock; figures become numbers, money text", () => {
    const v = parseInventory({ can_release: true, to_release: [RELEASE], depots: [DEPOT] });
    expect(v.to_release[0].stage).toBe("AWAITING_RELEASE");
    expect(v.to_release[0].units).toBe(6);
    expect(v.to_release[0].total_amount).toBe("24000");
    expect(v.depots[0].items[0].available).toBe(95);
    expect(v.depots[0].items[1].unit_value).toBe("2500");
    expect(depotValue(v.depots[0])).toBe(521000);
  });

  it("refuses an unknown release stage and a depot with no items list", () => {
    expect(() => parseInventory({ can_release: true, to_release: [{ ...RELEASE, stage: "SHIPPED" }], depots: [] })).toThrow();
    expect(() => parseInventory({ can_release: false, to_release: [], depots: [{ ...DEPOT, items: undefined }] })).toThrow();
  });

  it("accepts a depot without an SLA (the inventory shows it as such)", () => {
    const v = parseInventory({ can_release: false, to_release: [], depots: [{ ...DEPOT, sla: null }] });
    expect(v.depots[0].sla).toBeNull();
  });

  it("parses the close of business and keeps an unknown variance as words", () => {
    const v = parseCob({
      business_date: "2026-12-13",
      today: "2026-12-14",
      can_run: true,
      depots: [{ warehouse_id: DEPOT.warehouse_id, name: DEPOT.name, stockist: "Halima Yusuf", reconciliation: REC },
               { warehouse_id: "d0000000-0000-4000-8000-000000000002", name: "Omole Depot", stockist: null, reconciliation: null }],
      recent: [{ business_date: "2026-12-13", depots: 2, variances: 1, signed_off: 0 }],
    });
    const r = v.depots[0].reconciliation!;
    expect(r.opening_units).toBe(120);
    expect(r.shrinkage_value).toBe("4000.00");
    expect(r.variances.map(varianceWords)).toEqual(["Shrinkage above the SLA tolerance", "something newer"]);
    expect(v.depots[1].reconciliation).toBeNull();
  });
});

describe("the sign-off note", () => {
  it("needs 10 characters when the day has a variance", () => {
    expect(noteRefusal("VARIANCE_DETECTED", "  broken ")).toMatch(/at least 10/);
    expect(noteRefusal("VARIANCE_DETECTED", "One bottle broken at the count")).toBeNull();
  });
  it("may be empty on a matched day, never over 1000 characters", () => {
    expect(noteRefusal("MATCHED", "")).toBeNull();
    expect(noteRefusal("MATCHED", "x".repeat(1001))).toMatch(/1000/);
  });
});

describe("words and dates", () => {
  it("says the SLA fee", () => {
    expect(feeWords(parseInventory({ can_release: false, to_release: [], depots: [DEPOT] }).depots[0].sla!)).toBe("₦100 a unit delivered");
    expect(feeWords({ ...parseInventory({ can_release: false, to_release: [], depots: [DEPOT] }).depots[0].sla!,
                      handling_fee_kind: "PERCENT", handling_fee_per_unit: null, handling_fee_bps: 250 })).toBe("2.5% of goods delivered");
  });
  it("says basis points as a short percentage", () => {
    expect([percentWords(50), percentWords(100), percentWords(250), percentWords(0)]).toEqual(["0.5%", "1%", "2.5%", "0%"]);
  });
  it("finds the Lagos day (UTC+1) and steps through days", () => {
    expect(lagosDate(new Date("2026-12-13T22:59:00Z"))).toBe("2026-12-13");
    expect(lagosDate(new Date("2026-12-13T23:00:00Z"))).toBe("2026-12-14");
    expect(addDays("2026-12-01", -1)).toBe("2026-11-30");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
  });
  it("says offline plainly and passes the server's refusal through", () => {
    expect(consignmentRefusal({ code: "NETWORK", message: "fetch failed" } as never)).toMatch(/No connection/);
    expect(consignmentRefusal({ code: "BUSINESS", message: "this order's stock is already released" } as never)).toBe(
      "this order's stock is already released");
  });
});
