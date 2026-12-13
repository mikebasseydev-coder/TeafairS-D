import { canRefuse, monveloWords, currentNotes, isTradeCode, parseContact, parseOrders, parseStock, parseToday, reasonRefusal, deskRefusal, telHref, tradeCodeState } from "./desk-reply";

const ORDER = {
  order_id: "0d000000-0000-4000-8000-000000000001",
  reference: "TR-0D0000",
  shop_name: "Funke Akande Provisions",
  address: "1 Ojodu Road",
  territory: "Ojodu-Berger",
  settlement_method: "CASH_ON_DELIVERY",
  total_amount: 24000,
  placed_at: "2026-12-12T09:00:00+00:00",
  owner_email_on_file: true,
  lines: [{ sku_code: "PURERIGIN-COCONUT-OIL-200ML", product_name: "Purerigin Coconut Oil", size_label: "200ml", qty: "6.000" }],
  status: "NEW",
  confirmed_at: null,
  dispatched_at: null,
  tracking_reference: null,
  code_sent_at: null,
  code_attempts_remaining: 5,
  code_locked_until: null,
  closed_at: null,
  refusal_reason: null,
};
const DEPOT = { id: "d0000000-0000-4000-8000-000000000001", name: "Ojodu Stockist Depot", territory: "Ojodu-Berger" };

describe("the STOCKIST's reads (B8b)", () => {
  it("parses the orders read; the total and quantities become text and numbers", () => {
    const v = parseOrders({ depots: [DEPOT], to_confirm: [ORDER], to_dispatch: [], in_transit: [], closed_today: [] });
    expect(v.to_confirm[0].total_amount).toBe("24000");
    expect(v.to_confirm[0].lines[0].qty).toBe(6);
  });

  it("the orders read carries no phone: a reply with one is still parsed, and the field is dropped", () => {
    const v = parseOrders({ depots: [DEPOT], to_confirm: [{ ...ORDER, contact_phone: "+2348011110001" }], to_dispatch: [], in_transit: [], closed_today: [] });
    expect(JSON.stringify(v)).not.toContain("+234");
  });

  it("parses today and stock", () => {
    const t = parseToday({
      depots: [DEPOT], to_confirm: 2, to_dispatch: 0, in_transit: 1, in_transit_value: "12000.00",
      delivered_today: 0, delivered_today_value: 0, refused_today: 0, stock: { products: 2, low: 1, out: 0 },
    });
    expect([t.to_confirm, t.in_transit_value, t.stock.low]).toEqual([2, "12000.00", 1]);
    const s = parseStock({ items: [{ warehouse_id: DEPOT.id, sku_code: "X", product_name: "X", size_label: null, carton_units: 12,
      on_hand: "18.000", reserved: "6.000", available: "12.000", nearest_expiry: null, state: "in_stock" }] });
    expect(s.items[0].available).toBe(12);
  });

  it("parses the just-in-time contact", () => {
    expect(parseContact({ order_id: ORDER.order_id, shop_name: "A", contact_phone: null }).contact_phone).toBeNull();
  });
});

describe("the STOCKIST's checks", () => {
  it("a trade code is six digits", () => {
    expect(["042917", "04291", "0429170", "abcdef"].map(isTradeCode)).toEqual([true, false, false, false]);
  });

  it("a refusal needs 5 to 300 characters", () => {
    expect(reasonRefusal("  no ")).not.toBeNull();
    expect(reasonRefusal("Out of stock")).toBeNull();
    expect(reasonRefusal("x".repeat(301))).not.toBeNull();
  });

  it("says where the code stands", () => {
    const now = Date.parse("2026-12-12T12:00:00Z");
    expect(tradeCodeState({ code_sent_at: null, code_locked_until: null }, now).tone).toBe("warning");
    expect(tradeCodeState({ code_sent_at: "2026-12-12T11:00:00Z", code_locked_until: null }, now).canConfirm).toBe(true);
    const locked = tradeCodeState({ code_sent_at: "x", code_locked_until: "2026-12-12T12:20:00Z" }, now);
    expect([locked.canConfirm, locked.words]).toEqual([false, "Locked for 20 min after wrong codes"]);
  });

  it("a tel: link keeps digits and the plus only", () => {
    expect(telHref("+234 801-111 0001")).toBe("tel:+2348011110001");
  });

  it("a wrong code says how many tries are left", () => {
    const e = { code: "WRONG_CODE", http: 422, message: "That delivery code is not right.", details: { attempts_remaining: 1 }, class: "business", terminal: true } as const;
    expect(deskRefusal(e)).toBe("That code is not right. 1 try left.");
  });
});

describe("a note on an order card (Redmi 14C, 2026-12-13)", () => {
  const view = (to_confirm: unknown[], to_dispatch: unknown[]) => parseOrders({ depots: [DEPOT], to_confirm, to_dispatch, in_transit: [], closed_today: [] });
  const queued = { [ORDER.order_id]: { tone: "info" as const, words: "Confirm queued.", stage: "NEW" as const } };

  it("stays while the order is at the stage it was written at", () => {
    expect(currentNotes(queued, view([ORDER], []))[ORDER.order_id]?.words).toBe("Confirm queued.");
  });

  it("goes once the order has moved on, or left the list", () => {
    expect(currentNotes(queued, view([], [{ ...ORDER, status: "CONFIRMED" }]))[ORDER.order_id]).toBeUndefined();
    expect(currentNotes(queued, view([], []))[ORDER.order_id]).toBeUndefined();
    expect(currentNotes(queued, null)[ORDER.order_id]).toBeUndefined();
  });
});

describe("the warehouse's reads (B8c)", () => {
  const WH = { id: "e0000000-0000-4000-8000-000000000001", name: "Omole Regional Warehouse", territory: "Omole-Agidingbi" };
  const BANK = { ...ORDER, settlement_method: "BANK_TRANSFER", warehouse: "Omole Regional Warehouse" };

  it("an uncleared bank transfer is AWAITING_FINANCE; a cleared one carries its transfer reference", () => {
    const v = parseOrders({
      warehouses: [WH],
      awaiting_finance: [{ ...BANK, status: "AWAITING_FINANCE", payment_cleared: false }],
      to_confirm: [{ ...BANK, order_id: "0d000000-0000-4000-8000-000000000002", payment_cleared: true, transfer_reference: "GTB-1234", cleared_at: "2026-12-13T09:00:00+00:00" }],
      to_dispatch: [],
      in_transit: [],
      closed_today: [],
      monvelo: [{ order_id: "0d000000-0000-4000-8000-000000000003", reference: "TR-0D0003", shop_name: "Bisi", territory: null, warehouse: null, total_amount: 12000, placed_at: "2026-12-13T08:00:00+00:00", status: "PAID" }],
    });
    expect(v.sites).toEqual([WH]);
    expect(v.awaiting_finance[0].status).toBe("AWAITING_FINANCE");
    expect(v.to_confirm[0].transfer_reference).toBe("GTB-1234");
    expect(v.monvelo[0].total_amount).toBe("12000");
    expect(monveloWords(v.monvelo[0].status)).toBe("Funded");
  });

  it("the depot's reply still parses, with no Finance section and no Monvelo", () => {
    const v = parseOrders({ depots: [DEPOT], to_confirm: [ORDER], to_dispatch: [], in_transit: [], closed_today: [] });
    expect(v.awaiting_finance).toEqual([]);
    expect(v.monvelo).toEqual([]);
    expect(v.to_confirm[0].payment_cleared).toBe(false);
  });

  it("today: Finance's queue, dispatched today and open Monvelo", () => {
    const t = parseToday({
      warehouses: [WH], awaiting_finance: 1, to_confirm: 1, to_dispatch: 0, in_transit: 0, in_transit_value: "0.00",
      dispatched_today: 2, delivered_today: 1, open_monvelo: 3, stock: { products: 2, low: 0, out: 0 },
    });
    expect([t.awaiting_finance, t.dispatched_today, t.open_monvelo, t.refused_today]).toEqual([1, 2, 3, 0]);
  });

  it("a bank transfer order is never refused at the desk", () => {
    expect(canRefuse({ settlement_method: "BANK_TRANSFER" })).toBe(false);
    expect(canRefuse({ settlement_method: "CASH_ON_DELIVERY" })).toBe(true);
  });
});
