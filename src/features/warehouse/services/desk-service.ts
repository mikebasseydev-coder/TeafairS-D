// The fulfilment desks' reads and writes (B8b, B8c; Spec B §8): the
// STOCKIST's depot and the logistics manager's Central/Regional warehouses
// share the writes; each desk has its own reads. Reads are live and
// uncached. Confirm, refuse and dispatch go through the offline queue, chained
// per order (a dispatch waits for its confirm); a replayed dispatch emails
// nothing. The delivery code, a new code and the shop's phone are online
// only: a fresh key per try, and the phone is fetched only when "Call shop"
// is tapped, never kept.
import { z } from "zod";
import type { Result } from "@/shared/network/errors";
import { gateway } from "@/shared/network/gateway";
import { newIdempotencyKey } from "@/shared/network/idempotency";
import { enqueue } from "@/shared/network/queue/engine";
import { registerQueueable } from "@/shared/network/queue/registry";
import { rpc } from "@/shared/network/rpc";
import {
  parseContact,
  parseOrders,
  parseStock,
  parseToday,
  type DeliveryContact,
  type Desk,
  type DeskOrders,
  type DeskStock,
  type DeskToday,
} from "./desk-reply";

const OrderOnly = z.object({ p_order_id: z.string().uuid() });
const Refuse = z.object({ p_order_id: z.string().uuid(), p_reason: z.string().trim().min(5).max(300) });
const Dispatch = z.object({ order_id: z.string().uuid(), tracking_reference: z.string().trim().min(1).max(100).optional() });

registerQueueable({ kind: "rpc", operation: "confirm_trade_order", schema: OrderOnly });
registerQueueable({ kind: "rpc", operation: "refuse_trade_order", schema: Refuse });
registerQueueable({ kind: "gateway", operation: "trade-order-dispatch", schema: Dispatch });

/** One chain per order: confirm, then dispatch. */
export const tradeGroup = (orderId: string) => `trade:${orderId}`;

const BAD_REPLY = { code: "BAD_REPLY", http: 0, message: "The reply could not be read.", details: null, class: "business", terminal: true } as const;

function parsed<T>(r: Result<unknown>, parse: (raw: unknown) => T): Result<T> {
  if (!r.ok) return r;
  try {
    return { ok: true, data: parse(r.data) };
  } catch {
    return { ok: false, error: { ...BAD_REPLY } };
  }
}

export function readDeskToday(desk: Desk): Promise<Result<DeskToday>> {
  return (desk === "warehouse" ? rpc("get_warehouse_today", {}) : rpc("get_stockist_today", {})).then((r) => parsed(r, parseToday));
}

export function readDeskOrders(desk: Desk): Promise<Result<DeskOrders>> {
  return (desk === "warehouse" ? rpc("get_warehouse_orders", {}) : rpc("get_stockist_orders", {})).then((r) => parsed(r, parseOrders));
}

export function readDeskStock(desk: Desk): Promise<Result<DeskStock>> {
  return (desk === "warehouse" ? rpc("get_warehouse_stock", {}) : rpc("get_stockist_stock", {})).then((r) => parsed(r, parseStock));
}

type OrderRef = { id: string; reference: string };

export function confirmOrder(o: OrderRef): string {
  return enqueue("confirm_trade_order", { p_order_id: o.id }, { label: `Confirm ${o.reference}`, group: tradeGroup(o.id) });
}

export function refuseOrder(o: OrderRef, reason: string): string {
  return enqueue("refuse_trade_order", { p_order_id: o.id, p_reason: reason.trim() }, { label: `Refuse ${o.reference}`, group: tradeGroup(o.id) });
}

export function dispatchTradeOrder(o: OrderRef, tracking?: string): string {
  const t = tracking?.trim();
  return enqueue(
    "trade-order-dispatch",
    { order_id: o.id, ...(t ? { tracking_reference: t } : {}) },
    { label: `Dispatch ${o.reference}`, preview: t ? `Tracking ${t}` : undefined, group: tradeGroup(o.id) },
  );
}

/** Online only, a fresh key per try. */
export function sendNewCode(orderId: string): Promise<Result<unknown>> {
  return gateway("trade-delivery-code", { idempotency_key: newIdempotencyKey(), order_id: orderId });
}

/** Online only, a fresh key per try: a wrong code is a 422 and the next try is a new request. */
export function confirmTradeDelivery(orderId: string, code: string): Promise<Result<unknown>> {
  return gateway("trade-delivery-confirm", { idempotency_key: newIdempotencyKey(), order_id: orderId, code });
}

/** Addition 1: the shop's phone, just in time and audited; only while the delivery is live. */
export async function fetchDeliveryContact(orderId: string): Promise<Result<DeliveryContact>> {
  return parsed(await rpc("get_active_delivery_contact", { p_order_id: orderId }), parseContact);
}
