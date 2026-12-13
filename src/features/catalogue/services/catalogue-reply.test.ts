import { ORDERING_ROLES, allowedSettlement, parseCatalogue, parseShops, READING_ROLES } from "./catalogue-reply";

const item = {
  sku_code: "PURERIGIN-COCONUT-OIL-200ML",
  product_name: "Purerigin Coconut Oil - 200ml",
  brand: "Purerigin",
  category: "Personal care",
  size_label: "200ml",
  image_key: "purerigin-coconut-oil-200ml",
  nafdac_number: "LG-IKJ-02-2134",
  unit_price: 4000.0,
  carton_units: 12,
  pack_units: 3,
  carton_price: 48000.0,
  stock: { status: "in_stock", available: 240.0 },
};

describe("catalogue reply (B7)", () => {
  it("reads the server's shape, numbers as numbers", () => {
    const c = parseCatalogue({ can_order: true, stock_known: true, territory: "Ojodu-Berger", items: [item] });
    expect(c.canOrder).toBe(true);
    expect(c.products[0]).toMatchObject({ unit_price: 4000, pack_units: 3, carton_units: 12, stock: { status: "in_stock", available: 240 } });
  });

  it("drops one malformed product, never the list", () => {
    const c = parseCatalogue({ can_order: false, stock_known: false, territory: null, items: [item, { sku_code: "X" }] });
    expect(c.products.map((p) => p.sku_code)).toEqual(["PURERIGIN-COCONUT-OIL-200ML"]);
  });

  it("keeps unknown stock as null, not zero", () => {
    const c = parseCatalogue({ can_order: true, stock_known: false, territory: null, items: [{ ...item, stock: { status: "unknown", available: null } }] });
    expect(c.products[0].stock).toEqual({ status: "unknown", available: null });
  });

  it("throws on a reply that is not a catalogue", () => {
    expect(() => parseCatalogue({ items: [] })).toThrow();
  });

  it("keeps a shop to its name, address and territory; anything else is dropped", () => {
    const shops = parseShops([
      { id: "5a000000-0000-4000-8000-000000000001", name: "Adewale Provisions", address: "15 Ojodu Road", territory_id: "7e000000-0000-4000-8000-000000000001", territory: "Ojodu-Berger", contact_phone: "+2348012345678" },
      { id: "not-a-uuid", name: "Bad" },
    ]);
    expect(shops).toHaveLength(1);
    expect(Object.keys(shops[0]).sort()).toEqual(["address", "id", "name", "territory", "territory_id"]);
    expect(JSON.stringify(shops)).not.toContain("2348012345678");
  });
});

describe("who orders (user ruling 2026-12-08)", () => {
  it("field reps and the shop owner order; a POS agent who owns a shop only reads", () => {
    expect([...ORDERING_ROLES]).toEqual(["ZSA", "ASA", "RETAIL_SHOP_OWNER"]);
    expect([...READING_ROLES]).toEqual(["POS_AGENT"]);
  });
});

describe("B8c: the ways the shop may pay", () => {
  it("a warehouse-routed catalogue offers bank transfer first and Monvelo; unknown ways are dropped", () => {
    const c = parseCatalogue({ can_order: true, stock_known: true, territory: null, items: [], fulfilment: "WAREHOUSE", settlements: ["BANK_TRANSFER", "MONVELO", "BARTER"] });
    expect(c.fulfilment).toBe("WAREHOUSE");
    expect(c.settlements).toEqual(["BANK_TRANSFER", "MONVELO"]);
  });

  it("an older reply allows every way", () => {
    expect(parseCatalogue({ can_order: true, stock_known: true, territory: null, items: [] }).settlements).toBeNull();
  });

  it("a choice the server no longer allows moves to the first allowed way", () => {
    expect(allowedSettlement("CASH_ON_DELIVERY", ["BANK_TRANSFER", "MONVELO"])).toBe("BANK_TRANSFER");
    expect(allowedSettlement("MONVELO", ["BANK_TRANSFER", "MONVELO"])).toBe("MONVELO");
    expect(allowedSettlement("CASH_ON_DELIVERY", null)).toBe("CASH_ON_DELIVERY");
  });
});
