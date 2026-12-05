// The Deliveries read's reply (B5b, migration 20261208120000): parsed, keeping
// only what the screen shows. A web order by its TF- reference, its total and
// its stage; never a buyer's name, phone or address, never the code itself.
import { z } from "zod";
import type { AppError } from "@/shared/network/errors";

/** Who opens Deliveries (get_fulfilment_queue's roles). */
export const FULFILMENT_ROLES = ["LOGISTICS_MANAGER", "ZSM", "TM", "DSM"] as const;
/** The field managers reach Deliveries from Home: their bar already holds five tabs. */
export const FIELD_FULFILMENT_ROLES = ["ZSM", "TM", "DSM"] as const;

const money = z.union([z.string(), z.number()]).transform((v) => String(v));

const ToDispatchRow = z.object({
  order_id: z.string().uuid(),
  public_reference: z.string(),
  total_amount: money,
  line_count: z.number().int().nonnegative(),
  placed_at: z.string(),
});
export type ToDispatch = z.infer<typeof ToDispatchRow>;

const OutForDeliveryRow = z.object({
  order_id: z.string().uuid(),
  public_reference: z.string(),
  total_amount: money,
  dispatched_at: z.string(),
  has_tracking: z.boolean(),
  code_sent: z.boolean(),
  resends_today: z.number().int().nonnegative(),
  locked_until: z.string().nullable(),
  needs_zsm: z.boolean(),
  delivered_via: z.enum(["FIELD_STAFF", "COURIER"]),
});
export type OutForDelivery = z.infer<typeof OutForDeliveryRow>;

const Queue = z.object({ to_dispatch: z.array(ToDispatchRow), out_for_delivery: z.array(OutForDeliveryRow), can_dispatch: z.boolean() });
export type FulfilmentQueue = z.infer<typeof Queue>;

export function parseQueue(raw: unknown): FulfilmentQueue {
  return Queue.parse(raw);
}

/** A delivery code is the four digits the buyer reads out (A5). */
export function isCode(s: string): boolean {
  return /^\d{4}$/.test(s);
}

export type CodeState = { words: string; tone: "success" | "warning" | "danger" | "pending"; canConfirm: boolean };

/** Where the buyer's code stands, in words, and whether a code may be tried now. */
export function codeState(o: Pick<OutForDelivery, "code_sent" | "locked_until" | "needs_zsm">, now: number): CodeState {
  if (o.needs_zsm) return { words: "Locked: a ZSM must resend the code", tone: "danger", canConfirm: false };
  if (o.locked_until && Date.parse(o.locked_until) > now) {
    const min = Math.max(1, Math.ceil((Date.parse(o.locked_until) - now) / 60_000));
    return { words: `Locked for ${min} min after wrong codes`, tone: "danger", canConfirm: false };
  }
  if (!o.code_sent) return { words: "Code not sent yet", tone: "warning", canConfirm: true };
  return { words: "Buyer has the code", tone: "success", canConfirm: true };
}

/**
 * A refusal in words. The gateway's 422 copy is shown as it is
 * (WRONG_PIN, LOCKED, the database's P0001 text); a lost connection says so.
 */
export function refusalWords(e: AppError): string {
  if (e.code === "NETWORK") return "No connection. Codes are never queued: try again when this phone is back online.";
  return e.message;
}
