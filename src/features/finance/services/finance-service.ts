// Finance's reads and its one write (B8c). The list is a live, uncached read.
// Clearing a transfer is online only, with a fresh key per try: a typo in the
// bank's reference is corrected and sent again as a new request, and a
// clearance never waits in a phone's queue, where a second officer could
// clear the same transfer meanwhile.
import type { Result } from "@/shared/network/errors";
import { newIdempotencyKey } from "@/shared/network/idempotency";
import { rpc } from "@/shared/network/rpc";
import { normaliseReference, parseTransfers, type Transfers } from "./finance-reply";

const BAD_REPLY = { code: "BAD_REPLY", http: 0, message: "The reply could not be read.", details: null, class: "business", terminal: true } as const;

export async function readTransfers(): Promise<Result<Transfers>> {
  const r = await rpc("get_trade_payments_to_clear", {});
  if (!r.ok) return r;
  try {
    return { ok: true, data: parseTransfers(r.data) };
  } catch {
    return { ok: false, error: { ...BAD_REPLY } };
  }
}

export function clearTransfer(orderId: string, reference: string): Promise<Result<unknown>> {
  return rpc("approve_trade_order_payment", { p_idempotency_key: newIdempotencyKey(), p_order_id: orderId, p_reference: normaliseReference(reference) });
}
