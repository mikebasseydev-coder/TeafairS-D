// The trade catalogue (B7, migration 20261210120000), parsed. A product that
// does not parse is dropped on its own, never the whole list. Prices are per
// unit (bottle) at the trade price; the trade buys whole packs (break-bulk)
// or cartons, so the app sells in those two units only. Nothing here carries
// a phone or an owner: the shop list is name and address only.
import { z } from "zod";

/**
 * Who orders from the catalogue: field reps (ZSA, ASA) for the shops on their
 * beat, and, since the user's ruling of 2026-12-08, a shop owner for their own
 * shop (the server names the accountable field agent).
 */
export const ORDERING_ROLES = ["ZSA", "ASA", "RETAIL_SHOP_OWNER"] as const;
/** Who reads it without ordering: a POS agent who owns a shop (B4d). */
export const READING_ROLES = ["POS_AGENT"] as const;

const money = z.union([z.string(), z.number()]).transform((v) => Number(v)).pipe(z.number().nonnegative().finite());
const units = z.union([z.string(), z.number()]).transform((v) => Number(v)).pipe(z.number().int().positive());

export const STOCK_STATUSES = ["in_stock", "low", "out", "unknown"] as const;
export type StockStatus = (typeof STOCK_STATUSES)[number];

const product = z.object({
  sku_code: z.string().min(1).max(40),
  product_name: z.string().min(1).max(120),
  brand: z.string().min(1).max(60),
  category: z.string().nullable().optional().transform((v) => v ?? null),
  size_label: z.string().max(16).nullable().optional().transform((v) => v ?? null),
  image_key: z.string().max(63).nullable().optional().transform((v) => v ?? null),
  nafdac_number: z.string().max(32).nullable().optional().transform((v) => v ?? null),
  unit_price: money,
  carton_units: units.nullable().optional().transform((v) => v ?? null),
  pack_units: units,
  carton_price: money.nullable().optional().transform((v) => v ?? null),
  stock: z.object({
    status: z.enum(STOCK_STATUSES),
    available: z.union([z.string(), z.number()]).nullable().transform((v) => (v == null ? null : Math.max(0, Math.floor(Number(v))))),
  }),
});
export type Product = z.infer<typeof product>;

export const SETTLEMENTS = ["CASH_ON_DELIVERY", "TRANSFER_ON_DELIVERY", "BANK_TRANSFER", "MONVELO"] as const;
export type Settlement = (typeof SETTLEMENTS)[number];

/** Who ships the order: a stockist depot or a Central/Regional warehouse. Either way the shop pays first (B8d). */
export type Fulfilment = "DEPOT" | "WAREHOUSE" | null;

export type Catalogue = {
  canOrder: boolean;
  stockKnown: boolean;
  territory: string | null;
  products: Product[];
  fulfilment: Fulfilment;
  /** The ways this shop may pay here, in the server's order; null from an older server (every way). */
  settlements: Settlement[] | null;
};

export function parseCatalogue(raw: unknown): Catalogue {
  const o = z
    .object({
      can_order: z.boolean(),
      stock_known: z.boolean(),
      territory: z.string().nullable(),
      items: z.array(z.unknown()).max(500),
      fulfilment: z.enum(["DEPOT", "WAREHOUSE"]).nullable().optional(),
      // unknown ways are dropped, never refused: a newer server may offer more
      settlements: z.array(z.string()).optional(),
    })
    .parse(raw);
  const products: Product[] = [];
  for (const item of o.items) {
    const r = product.safeParse(item);
    if (r.success) products.push(r.data);
  }
  const settlements = o.settlements ? o.settlements.filter((s): s is Settlement => (SETTLEMENTS as readonly string[]).includes(s)) : null;
  return { canOrder: o.can_order, stockKnown: o.stock_known, territory: o.territory, products, fulfilment: o.fulfilment ?? null, settlements };
}

/** The settlement to keep when the allowed ways change: the current one if still allowed, else the first allowed. */
export function allowedSettlement(current: Settlement, allowed: readonly Settlement[] | null): Settlement {
  if (!allowed || allowed.length === 0 || allowed.includes(current)) return current;
  return allowed[0];
}

const shop = z.object({
  id: z.string().uuid(),
  name: z.string().min(1).max(120),
  address: z.string().max(240).nullable(),
  territory_id: z.string().uuid(),
  territory: z.string().max(120),
});
export type OrderShop = z.infer<typeof shop>;

export function parseShops(raw: unknown): OrderShop[] {
  return z.array(z.unknown()).max(300).parse(raw).flatMap((s) => {
    const r = shop.safeParse(s);
    return r.success ? [r.data] : [];
  });
}

export const STOCK_WORDS: Record<StockStatus, string> = {
  in_stock: "In stock",
  low: "Low stock",
  out: "Out of stock",
  unknown: "Stock not known",
};
