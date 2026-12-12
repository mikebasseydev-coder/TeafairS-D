// Payout and verification's read and write (B8b Addition 2). The write is
// online only, a fresh key per save: it carries a BVN and an account number,
// which must never sit in this phone's queue. The reply is the masked
// summary; the typed numbers are dropped from the screen once saved.
import type { Result } from "@/shared/network/errors";
import { newIdempotencyKey } from "@/shared/network/idempotency";
import { rpc } from "@/shared/network/rpc";
import { parsePayout, type PayoutSummary } from "./payout-reply";

function parsed(r: Result<unknown>): Result<PayoutSummary> {
  if (!r.ok) return r;
  try {
    return { ok: true, data: parsePayout(r.data) };
  } catch {
    return { ok: false, error: { code: "BAD_REPLY", http: 0, message: "The reply could not be read.", details: null, class: "business", terminal: true } };
  }
}

export async function readPayout(): Promise<Result<PayoutSummary>> {
  return parsed(await rpc("get_my_payout_profile", {}));
}

export async function savePayout(a: { phone: string | null; bvn: string | null; bankCode: string | null; account: string | null }): Promise<Result<PayoutSummary>> {
  return parsed(
    await rpc("upsert_agent_payout_profile", {
      p_idempotency_key: newIdempotencyKey(),
      // null keeps what is on file
      p_phone: a.phone as string,
      p_bvn: a.bvn as string,
      p_bank_code: a.bankCode as string,
      p_account_number: a.account as string,
    }),
  );
}
