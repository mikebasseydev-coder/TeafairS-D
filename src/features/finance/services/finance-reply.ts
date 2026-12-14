// Finance's bank transfer clearance (B8c, 2026-12-13), parsed. A bank
// transfer order at a Central/Regional warehouse is confirmed and dispatched
// only once Finance clears its transfer with the bank's reference. Names and
// totals only: no phone, account number or BVN.
import { z } from "zod";
import type { AppError } from "@/shared/network/errors";

const money = z.union([z.string(), z.number()]).transform((v) => String(v));

const ToClear = z.object({
  order_id: z.string().uuid(),
  reference: z.string(),
  shop_name: z.string(),
  territory: z.string().nullable(),
  warehouse: z.string().nullable(),
  total_amount: money,
  placed_at: z.string(),
  placed_by: z.string().nullable(),
  can_clear: z.boolean(),
  hold_until: z.string().nullable(),
  // B9: shop stock credit already applied; the transfer covers only the rest
  credit_applied: money.optional().transform((v) => v ?? "0"),
  to_pay: money.optional(),
});
export type TransferToClear = z.infer<typeof ToClear>;

const Cleared = z.object({
  order_id: z.string().uuid(),
  reference: z.string(),
  shop_name: z.string(),
  total_amount: money,
  transfer_reference: z.string(),
  cleared_at: z.string(),
  cleared_by: z.string().nullable(),
});
export type ClearedTransfer = z.infer<typeof Cleared>;

const TransfersSchema = z.object({ to_clear: z.array(ToClear), cleared_today: z.array(Cleared) });
export type Transfers = z.infer<typeof TransfersSchema>;

export function parseTransfers(raw: unknown): Transfers {
  return TransfersSchema.parse(raw);
}

/** The bank's reference as the database keeps it: trimmed, spaces collapsed, upper case. */
export function normaliseReference(s: string): string {
  return s.trim().replace(/\s+/g, " ").toUpperCase();
}

/** Why a typed reference cannot be sent yet, or null when it can. */
export function referenceRefusal(s: string): string | null {
  const r = normaliseReference(s);
  if (r.length < 4) return "Type the bank's transfer reference (at least 4 characters).";
  if (r.length > 60) return "Keep the reference under 60 characters.";
  if (!/^[A-Z0-9][A-Z0-9 /._-]+$/.test(r)) return "Use letters, digits, spaces and / . _ - only.";
  return null;
}

/** A refusal in words: the database's copy as it is; a lost connection says so. */
export function financeRefusal(e: AppError): string {
  if (e.code === "NETWORK") return "No connection. Try again when this phone is back online.";
  return e.message;
}
