// Made-up figures for the gallery's restock samples (never a real shop,
// order or person). Shaped like the database's replies, so they go through
// the same parsers as the live reads.

export const ACTIVE_FIXTURE = {
  role: "RETAIL_SHOP_OWNER",
  shops: 2,
  active: {
    count: 4,
    orders: [
      { ref: "8F2A41C0", stage: "IN_TRANSIT", placed_at: "2026-12-04T07:10:00Z", total: "48000.00", items: 2 },
      { ref: "3B91D7E2", stage: "PAID", placed_at: "2026-12-03T15:20:00Z", total: "12000.00", items: 1 },
      { ref: "C4E07A19", stage: "PENDING", placed_at: "2026-12-03T09:05:00Z", total: "135500.00", items: 4 },
    ],
  },
};

export const NOTHING_ACTIVE_FIXTURE = { role: "RETAIL_SHOP_OWNER", shops: 2, active: { count: 0, orders: [] } };

export const RESTOCK_FIXTURE = {
  role: "RETAIL_SHOP_OWNER",
  shops: 2,
  generated_at: "2026-12-04T09:00:00Z",
  buy_again: [
    { sku: "PURERIGIN-COCONUT-OIL-200ML", name: "Purerigin Coconut Oil 200ml", last_qty: "12", last_ordered_on: "2026-12-03", price: "4000.00" },
    { sku: "PURERIGIN-COCONUT-OIL-100ML", name: "Purerigin Coconut Oil 100ml", last_qty: "24", last_ordered_on: "2026-12-03", price: "2500.00" },
    { sku: "TIGER-TEA-50", name: "Tiger Tea, 50 bags", last_qty: "6", last_ordered_on: "2026-11-28", price: "1800.00" },
  ],
  invoices: [
    { ref: "7D13B5F8", delivered_on: "2026-12-02", total: "108000.00", items: 2, paid: true },
    { ref: "E9A2C640", delivered_on: "2026-11-27", total: "48000.00", items: 1, paid: false },
  ],
};

export const EMPTY_RESTOCK_FIXTURE = { role: "POS_AGENT", shops: 0, generated_at: "2026-12-04T09:00:00Z", buy_again: [], invoices: [] };
