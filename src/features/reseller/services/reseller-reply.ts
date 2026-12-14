// The premise retailer's workspace (B9, 2026-12-14), parsed. A retailer with
// no inventory books paid-first orders for its premise: collected from a
// paired shop's shelf (SHOP_PICKUP), from the territory's stockist depot
// (STOCKIST_PICKUP), or dispatched to the premise (DIRECT_DISPATCH). Every
// order is a bank transfer cleared by Finance first. Names and money only:
// never a phone.
import { z } from "zod";
import type { AppError } from "@/shared/network/errors";

const money = z.union([z.string(), z.number()]).transform((v) => String(v));
const num = z.union([z.string(), z.number()]).transform((v) => Number(v));

export const FULFILMENT_MODES = ["SHOP_PICKUP", "STOCKIST_PICKUP", "DIRECT_DISPATCH"] as const;
export type FulfilmentMode = (typeof FULFILMENT_MODES)[number];

export const MODE_WORDS: Record<FulfilmentMode, { label: string; sub: string }> = {
  SHOP_PICKUP: { label: "Nearby shop pickup", sub: "Collect from a paired shop's shelf" },
  STOCKIST_PICKUP: { label: "Stockist depot pickup", sub: "Collect from the territory's depot" },
  DIRECT_DISPATCH: { label: "Direct dispatch", sub: "Delivered to your premise" },
};

export const PREMISE_STAGES = [
  "AWAITING_FINANCE",
  "AWAITING_RELEASE",
  "AWAITING_FULFILMENT",
  "CONFIRMED",
  "READY_FOR_PICKUP",
  "IN_TRANSIT",
  "COMPLETED",
  "CANCELLED",
] as const;
export type PremiseStage = (typeof PREMISE_STAGES)[number];

export const STAGE_WORDS: Record<PremiseStage, { words: string; tone: "neutral" | "info" | "warning" | "success" | "danger" }> = {
  AWAITING_FINANCE: { words: "Awaiting Finance", tone: "warning" },
  AWAITING_RELEASE: { words: "Awaiting release", tone: "info" },
  AWAITING_FULFILMENT: { words: "Paid: being prepared", tone: "info" },
  CONFIRMED: { words: "Confirmed", tone: "info" },
  READY_FOR_PICKUP: { words: "Ready for pickup", tone: "success" },
  IN_TRANSIT: { words: "On the way", tone: "info" },
  COMPLETED: { words: "Completed", tone: "success" },
  CANCELLED: { words: "Cancelled", tone: "neutral" },
};

const Shop = z.object({ shop_id: z.string().uuid(), shop_name: z.string(), address: z.string().nullable() });
export type PairedShop = z.infer<typeof Shop>;

const Home = z.object({
  premise: z.object({ name: z.string(), kind: z.string(), address: z.string(), territory: z.string().nullable() }).nullable(),
  dsa: z.string().nullable(),
  email_on_file: z.boolean(),
  modes: z.object({ SHOP_PICKUP: z.boolean(), STOCKIST_PICKUP: z.boolean(), DIRECT_DISPATCH: z.boolean() }),
  today: z.object({ orders: num, value: money }),
  open: z.object({ awaiting_finance: num, in_progress: num, ready_for_pickup: num }),
  earnings: z.object({ pending: money, earned: money, earned_this_month: money, pending_value: money, earned_value: money }),
  shops: z.array(Shop),
});
export type ResellerHome = z.infer<typeof Home>;

const Line = z.object({ sku_code: z.string(), product_name: z.string().nullable(), size_label: z.string().nullable(), qty: num });

const Order = z.object({
  order_id: z.string().uuid(),
  reference: z.string(),
  fulfilment_mode: z.enum(FULFILMENT_MODES),
  stage: z.enum(PREMISE_STAGES),
  total_amount: money,
  placed_at: z.string(),
  premise_name: z.string().nullable(),
  location: z.string().nullable(),
  location_address: z.string().nullable(),
  units: num,
  lines: z.array(Line),
  payment_cleared: z.boolean(),
  code_sent_at: z.string().nullable(),
  closed_at: z.string().nullable(),
  attribution_status: z.enum(["PENDING", "EARNED", "VOID"]).nullable(),
  retailer_commission: money.nullable(),
  can_cancel: z.boolean(),
});
export type ResellerOrder = z.infer<typeof Order>;

const Item = z.object({
  sku_code: z.string(),
  product_name: z.string(),
  brand: z.string().nullable(),
  size_label: z.string().nullable(),
  image_key: z.string().nullable(),
  unit_price: money,
  carton_units: num.nullable(),
  pack_units: num,
  depot_available: num.nullable(),
  warehouse_available: num.nullable(),
});
export type PremiseItem = z.infer<typeof Item>;

const Catalogue = z.object({
  depot: z.string().nullable(),
  warehouse: z.string().nullable(),
  settlements: z.array(z.string()),
  shops: z.array(Shop),
  items: z.array(Item),
});
export type PremiseCatalogue = z.infer<typeof Catalogue>;

export const parseResellerHome = (raw: unknown): ResellerHome => Home.parse(raw);
export const parseResellerOrders = (raw: unknown): ResellerOrder[] => z.object({ orders: z.array(Order) }).parse(raw).orders;
export const parsePremiseCatalogue = (raw: unknown): PremiseCatalogue => Catalogue.parse(raw);

/** The modes this retailer can book now, in order. */
export function availableModes(c: PremiseCatalogue): FulfilmentMode[] {
  const out: FulfilmentMode[] = [];
  if (c.shops.length > 0) out.push("SHOP_PICKUP");
  if (c.depot) out.push("STOCKIST_PICKUP");
  if (c.warehouse) out.push("DIRECT_DISPATCH");
  return out;
}

/**
 * What the mode can supply of an item: a shop's shelf is not counted
 * (null: the shop owner decides at the counter); a depot or warehouse is.
 */
export function availableFor(item: PremiseItem, mode: FulfilmentMode): number | null {
  if (mode === "SHOP_PICKUP") return null;
  return mode === "STOCKIST_PICKUP" ? item.depot_available : item.warehouse_available;
}

export type Cart = Record<string, number>;

/** Packs to units, dropping empty lines; whole packs only (the server checks too). */
export function cartLines(items: PremiseItem[], cart: Cart): { sku_code: string; qty: number }[] {
  return items.filter((i) => (cart[i.sku_code] ?? 0) > 0).map((i) => ({ sku_code: i.sku_code, qty: (cart[i.sku_code] ?? 0) * i.pack_units }));
}

export function cartTotal(items: PremiseItem[], cart: Cart): number {
  return items.reduce((s, i) => s + (cart[i.sku_code] ?? 0) * i.pack_units * Number(i.unit_price), 0);
}

/** Why the cart cannot be placed, or null. */
export function cartRefusal(items: PremiseItem[], cart: Cart, mode: FulfilmentMode | null, shopId: string | null): string | null {
  if (!mode) return "Choose how the order reaches you.";
  if (mode === "SHOP_PICKUP" && !shopId) return "Choose the shop you will collect from.";
  const lines = cartLines(items, cart);
  if (lines.length === 0) return "Add at least one pack.";
  for (const i of items) {
    const avail = availableFor(i, mode);
    const want = (cart[i.sku_code] ?? 0) * i.pack_units;
    if (want > 0 && avail !== null && want > avail) return `Only ${avail} of ${i.product_name} available there.`;
  }
  return null;
}

/** A refusal in words: the database's own copy; a lost connection says so. */
export function resellerRefusal(e: AppError): string {
  if (e.code === "NETWORK") return "No connection. Try again when this phone is back online.";
  return e.message;
}
