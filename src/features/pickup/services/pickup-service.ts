// The pickup counter's read and writes (B9). Every write is online only with a
// fresh key per try: putting an order on the counter emails the collector's
// code (a replay emails nothing), a code is checked while the collector waits,
// and credit is applied while the owner watches the total change.
import type { Result } from "@/shared/network/errors";
import { gateway } from "@/shared/network/gateway";
import { newIdempotencyKey } from "@/shared/network/idempotency";
import { rpc } from "@/shared/network/rpc";
import { parsePickups, type ShopPickups } from "./pickup-reply";

const BAD_REPLY = { code: "BAD_REPLY", http: 0, message: "The reply could not be read.", details: null, class: "business", terminal: true } as const;

export async function readPickups(): Promise<Result<ShopPickups>> {
  const r = await rpc("get_shop_pickups", {});
  if (!r.ok) return r;
  try {
    return { ok: true, data: parsePickups(r.data) };
  } catch {
    return { ok: false, error: { ...BAD_REPLY } };
  }
}

/** The order goes on the counter; the collector's code goes to their email. */
export function putOnCounter(orderId: string): Promise<Result<unknown>> {
  return gateway("trade-pickup-ready", { idempotency_key: newIdempotencyKey(), order_id: orderId });
}

/** A wrong code is a 422 and the next try is a new request. */
export function confirmHandover(orderId: string, code: string): Promise<Result<unknown>> {
  return gateway("trade-delivery-confirm", { idempotency_key: newIdempotencyKey(), order_id: orderId, code });
}

/** A new code for the collector (at most 3 an hour); the old one stops working. */
export function sendNewPickupCode(orderId: string): Promise<Result<unknown>> {
  return gateway("trade-delivery-code", { idempotency_key: newIdempotencyKey(), order_id: orderId });
}

/** Applies as much of the shop's credit as the restock order needs. */
export function applyCredit(orderId: string): Promise<Result<unknown>> {
  return rpc("apply_shop_stock_credit", { p_idempotency_key: newIdempotencyKey(), p_order_id: orderId });
}
