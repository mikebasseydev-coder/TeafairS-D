// Monvelo at checkout (B7, get_monvelo_checkout), parsed, and what it means
// for this cart. The request is all or nothing across the order's brands
// (A6 §7.2), so one brand without terms, or in its cure, makes the whole
// order ineligible today. Above a brand's room is not a refusal: the
// territory's TM approves it. Amounts only; never a lender or an agent.
import { z } from "zod";

const money = z.union([z.string(), z.number()]).transform((v) => Number(v)).pipe(z.number().finite());

const brand = z.object({
  brand: z.string().min(1).max(60),
  blocked: z.string().max(200).nullable(),
  limit: money,
  exposure: money,
  remaining: money,
});
export type CheckoutBrand = z.infer<typeof brand>;

const reply = z.object({
  available: z.boolean(),
  reason: z.string().max(300).nullable(),
  supply_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  cutoff_at: z.string(),
  brands: z.array(brand).max(200),
});
export type MonveloCheckout = z.infer<typeof reply>;

export const parseCheckout = (raw: unknown): MonveloCheckout => reply.parse(raw);

export type CheckoutRow = CheckoutBrand & { amount: number; overRoom: boolean };
export type CheckoutVerdict = {
  state: "available" | "unavailable";
  reason: string | null;
  rows: CheckoutRow[];
  /** Some brand is above its room: the TM approves before partners can claim. */
  needsApproval: boolean;
};

/** The cart's brands (and their amounts) against the reply. */
export function verdict(c: MonveloCheckout, amounts: Readonly<Record<string, number>>): CheckoutVerdict {
  if (!c.available) return { state: "unavailable", reason: c.reason ?? "the shop does not qualify today", rows: [], needsApproval: false };
  const rows: CheckoutRow[] = [];
  for (const [name, amount] of Object.entries(amounts)) {
    const b = c.brands.find((x) => x.brand.toLowerCase().trim() === name.toLowerCase().trim());
    if (!b) return { state: "unavailable", reason: `${name} has no approved Monvelo terms`, rows: [], needsApproval: false };
    rows.push({ ...b, amount, overRoom: amount > b.remaining });
  }
  const blocked = rows.find((r) => r.blocked);
  if (blocked) return { state: "unavailable", reason: `${blocked.brand}: ${blocked.blocked}`, rows, needsApproval: false };
  if (!rows.length) return { state: "unavailable", reason: "the cart is empty", rows, needsApproval: false };
  return { state: "available", reason: null, rows, needsApproval: rows.some((r) => r.overRoom) };
}
