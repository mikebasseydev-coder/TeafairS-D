// The consignment reads, parsed (B8d, 2026-12-14): every stockist depot's
// stock as the logistics manager and the TENANT_ADMIN see it
// (get_stockist_inventory), the orders waiting for Finance or for the LM's
// release, and the daily close-of-business reconciliation (get_stockist_cob)
// that the LM runs and signs off and Finance reads. Never a phone, an email
// or a bank detail: the stockist is a name, the money is figures.
import { z } from "zod";
import type { AppError } from "@/shared/network/errors";

const money = z.union([z.string(), z.number()]).transform((v) => String(v));
const num = z.union([z.string(), z.number()]).transform((v) => Number(v));
const optText = z.string().nullable().optional().transform((v) => v ?? null);

export const RELEASE_STAGES = ["AWAITING_FINANCE", "AWAITING_RELEASE", "NEW"] as const;
export type ReleaseStage = (typeof RELEASE_STAGES)[number];

const ReleaseRow = z.object({
  order_id: z.string().uuid(),
  reference: z.string(),
  shop_name: z.string(),
  territory: optText,
  depot: z.string(),
  warehouse_id: z.string().uuid(),
  total_amount: money,
  units: num,
  placed_at: z.string(),
  stage: z.enum(RELEASE_STAGES),
  cleared_at: optText,
  transfer_reference: optText,
  can_release: z.boolean(),
});
export type ReleaseOrder = z.infer<typeof ReleaseRow>;

const Sla = z.object({
  sla_id: z.string().uuid(),
  starts_on: z.string(),
  shrinkage_tolerance_bps: num,
  handling_fee_kind: z.enum(["PER_UNIT", "PERCENT"]),
  handling_fee_per_unit: money.nullable(),
  handling_fee_bps: num.nullable(),
});
export type StockistSla = z.infer<typeof Sla>;

const Item = z.object({
  sku_code: z.string(),
  product_name: z.string(),
  size_label: optText,
  on_hand: num,
  reserved: num,
  available: num,
  in_transit: num,
  unit_value: money,
  stock_value: money,
  last_movement_at: optText,
});
export type DepotItem = z.infer<typeof Item>;

const Depot = z.object({
  warehouse_id: z.string().uuid(),
  name: z.string(),
  territory: optText,
  stockist: optText,
  stockist_active: z.boolean(),
  sla: Sla.nullable(),
  items: z.array(Item),
});
export type DepotStock = z.infer<typeof Depot>;

const Inventory = z.object({ can_release: z.boolean(), to_release: z.array(ReleaseRow), depots: z.array(Depot) });
export type StockistInventory = z.infer<typeof Inventory>;

export function parseInventory(raw: unknown): StockistInventory {
  return Inventory.parse(raw);
}

/** The depot's consignment stock value at wholesale. */
export function depotValue(d: DepotStock): number {
  return d.items.reduce((s, i) => s + Number(i.stock_value), 0);
}

export const VARIANCES = ["NO_ACTIVE_SLA", "UNAPPROVED_RELEASE", "SHRINKAGE_OVER_TOLERANCE", "CREDIT_SHORTFALL", "CREDIT_SURPLUS"] as const;
export type Variance = (typeof VARIANCES)[number];

export const VARIANCE_WORDS: Record<Variance, string> = {
  NO_ACTIVE_SLA: "No active stockist SLA",
  UNAPPROVED_RELEASE: "Stock left without both approvals",
  SHRINKAGE_OVER_TOLERANCE: "Shrinkage above the SLA tolerance",
  CREDIT_SHORTFALL: "Stock out without a cleared credit",
  CREDIT_SURPLUS: "Cleared credit above the stock that left",
};

const Line = z.object({
  sku_code: z.string(),
  product_name: optText,
  size_label: optText,
  unit_value: money,
  opening_units: num,
  inbound_units: num,
  closing_units: num,
  net_outbound_units: num,
  dispatched_units: num,
  delivered_units: num,
  in_transit_units: num,
  reserved_units: num,
  transfers_out_units: num,
  shrinkage_units: num,
  unapproved_units: num,
});
export type CobLine = z.infer<typeof Line>;

const Reconciliation = z.object({
  reconciliation_id: z.string().uuid(),
  status: z.enum(["MATCHED", "VARIANCE_DETECTED"]),
  provisional: z.boolean(),
  opening_units: num,
  inbound_units: num,
  closing_units: num,
  net_outbound_units: num,
  dispatched_units: num,
  delivered_units: num,
  in_transit_units: num,
  reserved_units: num,
  transfers_out_units: num,
  shrinkage_units: num,
  shrinkage_value: money,
  shrinkage_tolerance_units: num,
  unapproved_units: num,
  released_units: num,
  dispatched_value: money,
  cleared_credit: money,
  credit_variance: money,
  cleared_credits_today: money,
  awaiting_dispatch_value: money,
  handling_fees: money,
  // an unknown code from a newer server is kept as words, not dropped
  variances: z.array(z.string()),
  computed_at: z.string(),
  signed_off_at: optText,
  signed_off_by: optText,
  sign_off_note: optText,
  can_sign_off: z.boolean(),
  lines: z.array(Line),
});
export type CobReconciliation = z.infer<typeof Reconciliation>;

const CobDepotRow = z.object({ warehouse_id: z.string().uuid(), name: z.string(), stockist: optText, reconciliation: Reconciliation.nullable() });
export type CobDepot = z.infer<typeof CobDepotRow>;

const Recent = z.object({ business_date: z.string(), depots: num, variances: num, signed_off: num });

const Cob = z.object({
  business_date: z.string(),
  today: z.string(),
  can_run: z.boolean(),
  depots: z.array(CobDepotRow),
  recent: z.array(Recent),
});
export type StockistCob = z.infer<typeof Cob>;

export function parseCob(raw: unknown): StockistCob {
  return Cob.parse(raw);
}

export function varianceWords(code: string): string {
  return (VARIANCE_WORDS as Record<string, string>)[code] ?? code.replace(/_/g, " ").toLowerCase();
}

/** A sign-off note: needed (10+ characters) when the day has a variance; at most 1000. */
export function noteRefusal(status: CobReconciliation["status"], note: string): string | null {
  const n = note.trim();
  if (n.length > 1000) return "The note is at most 1000 characters.";
  if (status === "VARIANCE_DETECTED" && n.length < 10) return "Explain the variance in at least 10 characters.";
  return null;
}

/** Basis points as a percentage, no trailing zeros: 250 -> "2.5%", 50 -> "0.5%", 100 -> "1%". */
export function percentWords(bps: number): string {
  return `${Number((bps / 100).toFixed(2))}%`;
}

/** The SLA's handling fee in words. */
export function feeWords(s: StockistSla): string {
  if (s.handling_fee_kind === "PER_UNIT") return `₦${Number(s.handling_fee_per_unit ?? 0).toLocaleString("en-NG")} a unit delivered`;
  return `${percentWords(s.handling_fee_bps ?? 0)} of goods delivered`;
}

/** The Lagos calendar date an ISO time falls on (YYYY-MM-DD). */
export function lagosDate(now: Date): string {
  return new Date(now.getTime() + 60 * 60 * 1000).toISOString().slice(0, 10);
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function consignmentRefusal(e: AppError): string {
  if (e.code === "NETWORK") return "No connection. Try again when this phone is back online.";
  return e.message;
}
