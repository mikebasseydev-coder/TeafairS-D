// Fulfilment's reads and writes (B5b, user rulings 2026-12-04, Spec B §8).
// Dispatch has no secret, so it goes through the offline queue: its key is
// made at enqueue and reused on every resend, and a replay sends the buyer
// nothing (the gateway only sends a code on the first answer). A delivery
// code and a resend are online only: each attempt gets a fresh key, because
// the stored request omits the code and a reused key would replay the first
// answer (a wrong code would stay wrong).
import { z } from "zod";
import type { Result } from "@/shared/network/errors";
import { gateway } from "@/shared/network/gateway";
import { newIdempotencyKey } from "@/shared/network/idempotency";
import { enqueue } from "@/shared/network/queue/engine";
import { registerQueueable } from "@/shared/network/queue/registry";
import { rpc } from "@/shared/network/rpc";
import { parseQueue, type FulfilmentQueue } from "./fulfilment-reply";

export const DispatchSchema = z.object({ order_id: z.string().uuid(), tracking_reference: z.string().trim().min(1).max(100).optional() });

registerQueueable({ kind: "gateway", operation: "order-dispatch", schema: DispatchSchema });

export const dispatchGroup = (orderId: string) => `dispatch:${orderId}`;

export async function readFulfilmentQueue(): Promise<Result<FulfilmentQueue>> {
  const r = await rpc("get_fulfilment_queue", {});
  if (!r.ok) return r;
  try {
    return { ok: true, data: parseQueue(r.data) };
  } catch {
    return { ok: false, error: { code: "BAD_REPLY", http: 0, message: "The reply could not be read.", details: null, class: "business", terminal: true } };
  }
}

/** Queues a dispatch; returns its key (also the queue entry's id). */
export function dispatchOrder(order: { id: string; reference: string }, tracking?: string): string {
  const t = tracking?.trim();
  return enqueue(
    "order-dispatch",
    DispatchSchema.parse({ order_id: order.id, ...(t ? { tracking_reference: t } : {}) }),
    { label: `Dispatch ${order.reference}`, preview: t ? `Tracking ${t}` : undefined, group: dispatchGroup(order.id) },
  );
}

/** Online only, a fresh key per attempt (Spec B §8). */
export function resendCode(orderId: string): Promise<Result<unknown>> {
  return gateway("order-delivery-pin", { idempotency_key: newIdempotencyKey(), order_id: orderId });
}

/** Online only, a fresh key per attempt: a wrong code is a 422 and the next try is a new request. */
export function confirmDelivery(orderId: string, code: string): Promise<Result<unknown>> {
  return gateway("order-delivery-confirm", { idempotency_key: newIdempotencyKey(), order_id: orderId, pin: code });
}
