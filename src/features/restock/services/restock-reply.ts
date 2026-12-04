// The shop owner's restock home (B4d, migration 20261206120000), parsed slice
// by slice: a slice missing or malformed fails its own tile, never its
// neighbours (Spec B §4 Bento rule). Only what a tile shows is kept: stages,
// money, dates, product names and a short reference. The replies carry no
// buyer, shop contact or code, and nothing here would keep one (NDPA).
import { z } from "zod";

/** Who gets the restock home: shop owners, and a POS agent who owns a shop (ruling 2026-12-04). */
export const RESTOCK_ROLES = ["RETAIL_SHOP_OWNER", "POS_AGENT"] as const;

const n = z.number().int().nonnegative();
const money = z.union([z.string(), z.number()]).transform((v) => String(v));
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}/);

export const STAGES = ["PENDING", "PAID", "IN_TRANSIT"] as const;
export type Stage = (typeof STAGES)[number];

const activeOrder = z.object({ ref: z.string().max(16), stage: z.enum(STAGES), placed_at: z.string(), total: money, items: n });
const buyAgain = z.object({ sku: z.string(), name: z.string(), last_qty: z.string(), last_ordered_on: date, price: money });
const invoice = z.object({ ref: z.string().max(16), delivered_on: date, total: money, items: n, paid: z.boolean() });

export type ActiveOrder = z.infer<typeof activeOrder>;
export type BuyAgainItem = z.infer<typeof buyAgain>;
export type Invoice = z.infer<typeof invoice>;

const activeShape = {
  shops: n,
  active: z.object({ count: n, orders: z.array(activeOrder).max(10) }),
};
const restockShape = {
  shops: n,
  buy_again: z.array(buyAgain).max(20),
  invoices: z.array(invoice).max(20),
  generated_at: z.string(),
};

export type ActiveView = { [K in keyof typeof activeShape]: z.infer<(typeof activeShape)[K]> | null };
export type RestockView = { [K in keyof typeof restockShape]: z.infer<(typeof restockShape)[K]> | null };

function slices(shape: Record<string, z.ZodTypeAny>, raw: unknown): Record<string, unknown> {
  const o = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(shape)) {
    const r = shape[k].safeParse(o[k]);
    out[k] = r.success ? r.data : null;
  }
  return out;
}

export const parseActive = (raw: unknown) => slices(activeShape, raw) as ActiveView;
export const parseRestock = (raw: unknown) => slices(restockShape, raw) as RestockView;

export const STAGE_WORDS: Record<Stage, string> = {
  PENDING: "Placed",
  PAID: "Paid, being packed",
  IN_TRANSIT: "On its way",
};
