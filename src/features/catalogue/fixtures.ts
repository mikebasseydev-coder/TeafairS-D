// Made-up catalogue data for the gallery and the unit tests (B7). The
// PureRigin rows carry the real trade prices and packs (2026-10-24); the
// other products and every stock count are invented.
import type { Catalogue, OrderShop, Product } from "./services/catalogue-reply";

const p = (o: Partial<Product> & Pick<Product, "sku_code" | "product_name" | "brand" | "unit_price" | "pack_units">): Product => ({
  category: null,
  size_label: null,
  image_key: null,
  nafdac_number: null,
  carton_units: null,
  carton_price: null,
  stock: { status: "in_stock", available: 240 },
  ...o,
});

export const PR_200 = p({
  sku_code: "PURERIGIN-COCONUT-OIL-200ML",
  product_name: "Purerigin Coconut Oil - 200ml",
  brand: "Purerigin",
  category: "Personal care",
  size_label: "200ml",
  image_key: "purerigin-coconut-oil-200ml",
  nafdac_number: "LG-IKJ-02-2134",
  unit_price: 4000,
  pack_units: 3,
  carton_units: 12,
  carton_price: 48000,
  stock: { status: "in_stock", available: 240 },
});

export const PR_100 = p({
  sku_code: "PURERIGIN-COCONUT-OIL-100ML",
  product_name: "Purerigin Coconut Oil - 100ml",
  brand: "Purerigin",
  category: "Personal care",
  size_label: "100ml",
  image_key: "purerigin-coconut-oil-100ml",
  nafdac_number: "LG-IKJ-02-2134",
  unit_price: 2500,
  pack_units: 6,
  carton_units: 24,
  carton_price: 60000,
  stock: { status: "low", available: 18 },
});

export const SUGAR = p({
  sku_code: "TFS-SUGAR-500G",
  product_name: "Teafair Select Granulated Sugar 500g",
  brand: "Teafair Select",
  size_label: "500g",
  unit_price: 950,
  pack_units: 1,
  carton_units: 24,
  carton_price: 22800,
});

export const RICE = p({
  sku_code: "GH-RICE-LG-5KG",
  product_name: "Gold Harvest Long Grain Rice 5kg",
  brand: "Gold Harvest",
  size_label: "5kg",
  unit_price: 8200,
  pack_units: 1,
  carton_units: 4,
  carton_price: 32800,
  stock: { status: "out", available: 0 },
});

export function catalogueFixture(o: Partial<Catalogue> = {}): Catalogue {
  return { canOrder: true, stockKnown: true, territory: "Ojodu-Berger", products: [PR_200, PR_100, SUGAR, RICE], fulfilment: "DEPOT", settlements: null, ...o };
}

export const SHOPS: OrderShop[] = [
  { id: "5a000000-0000-4000-8000-000000000001", name: "Adewale Provisions", address: "15 Ojodu Road, Ojodu, Lagos", territory_id: "7e000000-0000-4000-8000-000000000001", territory: "Ojodu-Berger" },
  { id: "5a000000-0000-4000-8000-000000000002", name: "Mama Nkechi Stores", address: "3 Berger Bus Stop, Lagos", territory_id: "7e000000-0000-4000-8000-000000000001", territory: "Ojodu-Berger" },
];
