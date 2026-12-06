// The three live Monvelo reads of B4b, parsed slice by slice: a slice that is
// missing or malformed fails its own tile, never its neighbours (Spec B §4
// Bento rule). Money stays the database's numeric text, for display only.
//
// Data minimisation (NDPA; A6 §16.2.2): the field read names the ZSA/ASA's
// own recruits; this parser keeps only their counts by status, so no partner
// name or code is held on the device. The portfolio never names a lender.
import { z } from "zod";

const n = z.number().int().nonnegative();
const money = z.union([z.string(), z.number()]).transform((v) => String(v));

/** Each key parsed alone; a bad slice is null. */
function slices<S extends Record<string, z.ZodType>>(raw: unknown, shape: S): { [K in keyof S]: z.infer<S[K]> | null } {
  const o = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const out = {} as { [K in keyof S]: z.infer<S[K]> | null };
  for (const k of Object.keys(shape) as (keyof S)[]) {
    const r = shape[k].safeParse(o[k as string]);
    out[k] = r.success ? r.data : null;
  }
  return out;
}

// ── shared pieces ──────────────────────────────────────────────────────
const pipeline = z.array(z.object({ status: z.string(), count: n, principal: money }));
const pledged = z.array(z.object({ supply_date: z.string(), pledged: money, remaining: money }));

// ── ZSA / ASA: get_monvelo_field_dashboard (A6 §23.1) ──────────────────
const recruitCounts = z
  .array(z.object({ status: z.string() }).passthrough())
  .transform((rows) => ({
    total: rows.length,
    active: rows.filter((r) => r.status === "ACTIVE").length,
    pending: rows.filter((r) => r.status === "PENDING").length,
  }));

const fieldShape = {
  role: z.string(),
  next_supply_date: z.string(),
  order_cutoff_at: z.string(),
  shops: z.object({ enrolled: n, paired: n, unpaired: n }),
  nominations_open: n,
  pipeline,
  pledged,
  holds_awaiting_you: n,
  my_recruits: recruitCounts,
  my_pairings_30d: z.object({ paired: n, unpaired: n }),
};
export type FieldView = ReturnType<typeof parseField>;
export function parseField(raw: unknown) {
  return slices(raw, fieldShape);
}

// ── TM: get_monvelo_tm_oversight (A6 §23.1) ─────────────────────────────
const fieldAgent = z.object({
  profile_id: z.string(),
  full_name: z.string().nullable(),
  role: z.string(),
  shops_enrolled: n,
  partners_recruited: z.object({ total: n, active: n, pending: n }),
  pairings: z.object({ paired: n, unpaired: n }),
  holds_decided: z.object({ allowed: n, declined: n }),
  financings_raised: z.object({ total: n, open: n, principal: money }),
});
const oversightShape = { since: z.string(), field_agents: z.array(fieldAgent) };
export type FieldAgentRow = z.infer<typeof fieldAgent>;
export type OversightView = ReturnType<typeof parseOversight>;
export function parseOversight(raw: unknown) {
  return slices(raw, oversightShape);
}

// ── TM, CSM, TENANT_ADMIN: get_monvelo_portfolio (B4b) ──────────────────
const portfolioShape = {
  role: z.string(),
  read_only: z.boolean(),
  scope: z.object({ kind: z.enum(["territory", "tenant"]), label: z.string().nullable() }),
  days: n,
  next_supply_date: z.string(),
  exposure: z.object({ total: money, financings: n, awaiting_delivery: money, delivered: money }),
  pipeline,
  overdue: z.object({ count: n, outstanding: money, late_charges: money }),
  refund_due: z.object({ count: n, principal: money }),
  window: z.object({
    raised: n,
    raised_principal: money,
    funded: n,
    repaid_on_time: n,
    repaid_late: n,
    repaid_principal: money,
    closed_by_claim: n,
    expired: n,
    cancelled: n,
  }),
  pledged,
  // masked: a rank and a share, never the lender
  lenders: z.object({ count: n, shares: z.array(z.object({ rank: n, share_bps: n })) }),
  territories: z.array(z.object({ territory_id: z.string(), name: z.string(), exposure: money, open: n, overdue: n })),
};
export type PortfolioView = ReturnType<typeof parsePortfolio>;
export function parsePortfolio(raw: unknown) {
  return slices(raw, portfolioShape);
}

/** The financing statuses in the order a request moves, with words for each. */
export const STATUS_WORDS: Record<string, string> = {
  REQUESTED: "Requested",
  AWAITING_APPROVAL: "Awaiting approval",
  OFFERED: "Offered to lenders",
  HELD: "Held for a decision",
  CLAIMED: "Claimed",
  FUNDED: "Funded",
  DELIVERED: "Delivered",
  DEFAULTED_WITH_LATE_CHARGE: "Overdue",
  REFUND_DUE: "Refund due",
  REPAID_WITHIN_WINDOW: "Repaid on time",
  REPAID_LATE: "Repaid late",
  EXPIRED: "Expired",
  CANCELLED: "Cancelled",
  CLOSED_BY_CLAIM: "Closed by claim",
};
export const OPEN_STATUSES = [
  "REQUESTED",
  "AWAITING_APPROVAL",
  "OFFERED",
  "HELD",
  "CLAIMED",
  "FUNDED",
  "DELIVERED",
  "DEFAULTED_WITH_LATE_CHARGE",
  "REFUND_DUE",
] as const;

/** Open requests only, in the order a request moves. */
export function openPipeline(rows: z.infer<typeof pipeline>) {
  return OPEN_STATUSES.map((s) => rows.find((r) => r.status === s)).filter((r): r is NonNullable<typeof r> => !!r);
}

// ── B6: get_monvelo_pending_decisions (ZSA, ASA, ZSM, TM) ───────────────
const decisionsShape = z.object({ kind: z.enum(["holds", "approvals"]), to_decide: n, watching: n });
export type PendingDecisions = z.infer<typeof decisionsShape>;
export function parseDecisions(raw: unknown): PendingDecisions {
  return decisionsShape.parse(raw);
}

/** The strip's words for a count: what the figure is, and what else is in view. */
export function decisionWords(d: PendingDecisions): { label: string; note: string } {
  if (d.kind === "approvals") return { label: "Approvals", note: d.to_decide ? "Credit requests waiting" : "None waiting" };
  if (d.watching) return { label: "Holds to decide", note: `${d.watching} more you oversee` };
  return { label: "Holds to decide", note: d.to_decide ? "15 min each" : "Nothing held" };
}
