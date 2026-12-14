// Payout and verification (B8b Addition 2): who may submit, the masked
// summary the database returns, and the same checks the database makes, so a
// mistake is caught before the request. The raw BVN and account number are
// never part of a reply: the summary carries last fours, the bank code and
// the phone only.
import { z } from "zod";
import type { AppError } from "@/shared/network/errors";

/** upsert_agent_payout_profile's roles. */
export const PAYOUT_ROLES = ["ASA", "DSA", "ZSA", "DSM", "TM", "ZSM", "STOCKIST", "PREMISE_RETAILER"] as const;

export function hasPayout(role: string | null | undefined): boolean {
  return !!role && (PAYOUT_ROLES as readonly string[]).includes(role);
}

const Summary = z.object({
  on_file: z.boolean(),
  phone: z.string().nullable(),
  bvn_on_file: z.boolean(),
  bvn_last4: z.string().nullable(),
  bank_code: z.string().nullable(),
  account_last4: z.string().nullable(),
  updated_at: z.string().nullable(),
});
export type PayoutSummary = z.infer<typeof Summary>;

export function parsePayout(raw: unknown): PayoutSummary {
  return Summary.parse(raw);
}

/** +234XXXXXXXXXX from 0…, 234… or +234… (spaces, dots, dashes and brackets ignored), as normalise_ng_mobile; else null. */
export function normaliseNgMobile(input: string): string | null {
  const d = input.replace(/[\s.()-]/g, "");
  if (/^0[789][01]\d{8}$/.test(d)) return `+234${d.slice(1)}`;
  if (/^234[789][01]\d{8}$/.test(d)) return `+${d}`;
  if (/^\+234[789][01]\d{8}$/.test(d)) return d;
  return null;
}

export type PayoutDraft = { phone: string; bvn: string; bankCode: string; account: string };
export const EMPTY_DRAFT: PayoutDraft = { phone: "", bvn: "", bankCode: "", account: "" };

export type DraftErrors = Partial<Record<keyof PayoutDraft, string>> & { form?: string };

/**
 * The fields to send, or what is wrong. A blank field keeps what is on file;
 * the first save needs all four (as the database).
 */
export function checkDraft(d: PayoutDraft, onFile: boolean): { ok: true; args: { phone: string | null; bvn: string | null; bankCode: string | null; account: string | null } } | { ok: false; errors: DraftErrors } {
  const errors: DraftErrors = {};
  const phone = d.phone.trim() ? normaliseNgMobile(d.phone) : null;
  if (d.phone.trim() && !phone) errors.phone = "Enter a Nigerian mobile number, such as 0803 123 4567.";
  const bvn = d.bvn.trim() || null;
  if (bvn && !/^\d{11}$/.test(bvn)) errors.bvn = "A BVN is 11 digits.";
  const bankCode = d.bankCode.trim() || null;
  if (bankCode && !/^\d{3,6}$/.test(bankCode)) errors.bankCode = "A bank code is 3 to 6 digits.";
  const account = d.account.trim() || null;
  if (account && !/^\d{10}$/.test(account)) errors.account = "An account number (NUBAN) is 10 digits.";
  if (Object.keys(errors).length) return { ok: false, errors };
  if (!onFile && !(phone && bvn && bankCode && account)) return { ok: false, errors: { form: "The first save needs your phone, BVN, bank code and account number." } };
  if (!phone && !bvn && !bankCode && !account) return { ok: false, errors: { form: "Change at least one field." } };
  return { ok: true, args: { phone, bvn, bankCode, account } };
}

/** "•••• 1234" for a last four, else "Not on file". */
export function masked(last4: string | null): string {
  return last4 ? `•••• ${last4}` : "Not on file";
}

export function payoutRefusal(e: AppError): string {
  if (e.code === "NETWORK") return "No connection. Your details are never queued: save again when this phone is back online.";
  return e.message;
}
