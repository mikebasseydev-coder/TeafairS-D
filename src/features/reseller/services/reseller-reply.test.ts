import {
  availableFor,
  availableModes,
  cartLines,
  cartRefusal,
  cartTotal,
  parsePremiseCatalogue,
  parseResellerHome,
  parseResellerOrders,
} from "./reseller-reply";

const SHOP = "5b000000-0000-4000-8000-000000000001";
const ORDER = "0d000000-0000-4000-8000-000000000001";

const catalogue = (over: Record<string, unknown> = {}) =>
  parsePremiseCatalogue({
    depot: "Ojodu Stockist Depot",
    warehouse: "Ojodu Stockist Depot",
    settlements: ["BANK_TRANSFER"],
    shops: [{ shop_id: SHOP, shop_name: "Funke Akande Provisions", address: "1 Ojodu Road" }],
    items: [
      {
        sku_code: "PURERIGIN-COCONUT-OIL-200ML",
        product_name: "PureRigin Coconut Oil",
        brand: "PureRigin",
        size_label: "200ml",
        image_key: null,
        unit_price: "4000.00",
        carton_units: 12,
        pack_units: 3,
        depot_available: "9.000",
        warehouse_available: 9,
      },
    ],
    ...over,
  });

describe("the premise retailer's shelf (B9)", () => {
  it("offers the modes it can serve, in order", () => {
    expect(availableModes(catalogue())).toEqual(["SHOP_PICKUP", "STOCKIST_PICKUP", "DIRECT_DISPATCH"]);
    expect(availableModes(catalogue({ shops: [], depot: null }))).toEqual(["DIRECT_DISPATCH"]);
  });

  it("a shop's shelf is not counted; a depot is", () => {
    const i = catalogue().items[0];
    expect(availableFor(i, "SHOP_PICKUP")).toBeNull();
    expect(availableFor(i, "STOCKIST_PICKUP")).toBe(9);
  });

  it("turns packs into units and totals at the wholesale price", () => {
    const c = catalogue();
    const cart = { "PURERIGIN-COCONUT-OIL-200ML": 2 };
    expect(cartLines(c.items, cart)).toEqual([{ sku_code: "PURERIGIN-COCONUT-OIL-200ML", qty: 6 }]);
    expect(cartTotal(c.items, cart)).toBe(24000);
  });

  it("says why an order cannot be placed", () => {
    const c = catalogue();
    expect(cartRefusal(c.items, {}, "DIRECT_DISPATCH", null)).toBe("Add at least one pack.");
    expect(cartRefusal(c.items, { "PURERIGIN-COCONUT-OIL-200ML": 1 }, "SHOP_PICKUP", null)).toBe("Choose the shop you will collect from.");
    expect(cartRefusal(c.items, { "PURERIGIN-COCONUT-OIL-200ML": 4 }, "STOCKIST_PICKUP", null)).toMatch(/Only 9/);
    expect(cartRefusal(c.items, { "PURERIGIN-COCONUT-OIL-200ML": 4 }, "SHOP_PICKUP", SHOP)).toBeNull();
  });

  it("parses the home and orders with no phone", () => {
    const home = parseResellerHome({
      premise: { name: "Amaka's Corner Kiosk", kind: "MARKET", address: "Stall 14", territory: "Ojodu-Berger" },
      dsa: "Musa Danladi",
      email_on_file: true,
      modes: { SHOP_PICKUP: true, STOCKIST_PICKUP: true, DIRECT_DISPATCH: true },
      today: { orders: 2, value: "36000.00" },
      open: { awaiting_finance: 1, in_progress: 0, ready_for_pickup: 1 },
      earnings: { pending: 0, earned: "0", earned_this_month: 0, pending_value: 0, earned_value: 0 },
      shops: [{ shop_id: SHOP, shop_name: "Funke Akande Provisions", address: null }],
    });
    expect(home.today.orders).toBe(2);
    const orders = parseResellerOrders({
      orders: [
        {
          order_id: ORDER,
          reference: "TR-0D0000",
          fulfilment_mode: "SHOP_PICKUP",
          stage: "AWAITING_FINANCE",
          total_amount: 12000,
          placed_at: "2026-12-14T09:00:00Z",
          premise_name: "Amaka's Corner Kiosk",
          location: "Funke Akande Provisions",
          location_address: "1 Ojodu Road",
          units: "3.000",
          lines: [],
          payment_cleared: false,
          code_sent_at: null,
          closed_at: null,
          attribution_status: "PENDING",
          retailer_commission: "0.00",
          can_cancel: true,
        },
      ],
    });
    expect(orders[0].total_amount).toBe("12000");
    expect(JSON.stringify([home, orders])).not.toMatch(/\+?234\d{8}/);
  });
});
