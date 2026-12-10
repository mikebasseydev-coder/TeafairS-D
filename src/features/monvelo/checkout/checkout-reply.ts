// Monvelo at checkout (B7, get_monvelo_checkout), parsed, and what it means
// for this cart. The request is all or nothing across the order's brands
// (A6 §7.2), so one brand without terms, or in its cure, makes the whole
// order ineligible today. Above a brand's room is not a refusal: the
// territory's TM approves it. Amounts only; never a lender or an agent.
//
// Onboarding on demand (user ruling 2026-12-08): a shop that has not given its
// Monvelo consent is no longer refused. The reply's `onboarding` says how the
// consent is given (the owner ticks it in the app, or a field rep spends the
// code emailed to the owner) and in which area; Monvelo can be chosen, and the
// order placed once the consent is in.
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

const onboarding = z.object({
  mode: z.enum(["OWNER_CONSENT", "OWNER_CODE"]),
  consent_version: z.string().min(1).max(40),
  area_id: z.string().uuid().nullable(),
  areas: z.array(z.object({ id: z.string().uuid(), name: z.string().min(1).max(120) })).max(50),
});
export type Onboarding = z.infer<typeof onboarding>;

const reply = z.object({
  available: z.boolean(),
  reason: z.string().max(300).nullable(),
  supply_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  cutoff_at: z.string(),
  onboarding: onboarding.nullable().optional().transform((v) => v ?? null),
  /** The shop's consent is on file (an ACTIVE enrolment; 2026-12-10). Older replies: false. */
  enrolled: z.boolean().optional().transform((v) => v ?? false),
  brands: z.array(brand).max(200),
});
export type MonveloCheckout = z.infer<typeof reply>;

export const parseCheckout = (raw: unknown): MonveloCheckout => reply.parse(raw);

export type CheckoutRow = CheckoutBrand & { amount: number; overRoom: boolean };
export type CheckoutVerdict = {
  /**
   * onboard: Monvelo can be chosen and the shop's consent comes first; `reason`
   * is then what still stops today's request after the consent (or null).
   */
  state: "available" | "unavailable" | "onboard";
  reason: string | null;
  rows: CheckoutRow[];
  /** Some brand is above its room: the TM approves before partners can claim. */
  needsApproval: boolean;
  /** Set while the shop's consent is still to be given. */
  onboarding: Onboarding | null;
};

/** The cart's brands (and their amounts) against the reply. */
export function verdict(c: MonveloCheckout, amounts: Readonly<Record<string, number>>): CheckoutVerdict {
  const ob = c.onboarding;
  const v = brandVerdict(c, amounts);
  // consent given, only the day stops it (Redmi, 2026-12-10): say so, or it
  // reads as a missing consent step
  if (!ob) return v.state === "unavailable" && c.enrolled ? { ...v, reason: `${v.reason} (consent on file)` } : v;
  // The server offers onboarding only when consent can be given now, so the
  // step always shows (2026-12-09): the day's gates (the cutoff, the supply
  // day) never hide it. Their reason rides along, for after the consent; the
  // area choice is not a reason, it is the step's first question.
  const later = v.state === "unavailable" && !(ob.area_id == null && ob.areas.length > 1) ? v.reason : null;
  return { ...v, state: "onboard", reason: later, onboarding: ob };
}

function brandVerdict(c: MonveloCheckout, amounts: Readonly<Record<string, number>>): CheckoutVerdict {
  const none = { needsApproval: false, onboarding: null };
  if (!c.available) return { state: "unavailable", reason: c.reason ?? "the shop does not qualify today", rows: [], ...none };
  const rows: CheckoutRow[] = [];
  for (const [name, amount] of Object.entries(amounts)) {
    const b = c.brands.find((x) => x.brand.toLowerCase().trim() === name.toLowerCase().trim());
    if (!b) return { state: "unavailable", reason: `${name} has no approved Monvelo terms`, rows: [], ...none };
    rows.push({ ...b, amount, overRoom: amount > b.remaining });
  }
  const blocked = rows.find((r) => r.blocked);
  if (blocked) return { state: "unavailable", reason: `${blocked.brand}: ${blocked.blocked}`, rows, ...none };
  if (!rows.length) return { state: "unavailable", reason: "the cart is empty", rows, ...none };
  return { state: "available", reason: null, rows, needsApproval: rows.some((r) => r.overRoom), onboarding: null };
}
