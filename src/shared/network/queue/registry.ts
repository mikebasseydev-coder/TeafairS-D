// What may be queued (Spec B §8). Each queueable operation is registered
// by its feature's services/ with a Zod schema; an invalid payload throws in
// the user's hands and is never queued. Anything with a PIN or a code, money,
// an upload slot, an invitation, a tenant switch or a decision is online
// only: it needs a fresh key per attempt (the stored request omits the
// secret, so a reused key would replay the first answer), so registering one
// throws.
import type { z } from "zod";
import type { QueueKind } from "./queue-model";

export type Queueable = { kind: QueueKind; operation: string; schema: z.ZodType<Record<string, unknown>> };

/** Spec B §8 "online only, never queued", by name or by prefix. */
export const ONLINE_ONLY: readonly string[] = [
  "change_tenant_pin",
  "set_tenant_pin",
  "accept_tenant_invitation",
  "decline_tenant_invitation",
  "set_active_tenant",
  "monvelo-fund",
  "otp-issue",
  "otp-verify",
  "order-delivery-pin",
  "order-delivery-confirm",
  "order-delivery-photo",
  "monvelo-confirm-delivery",
  "monvelo-confirm-repayment",
  "monvelo-shop-consent",
  "monvelo-cover-upload",
  // B8b: a delivery code is never queued; the payout details carry a BVN
  "trade-delivery-code",
  "trade-delivery-confirm",
  "upsert_agent_payout_profile",
  "get_active_delivery_contact",
];
const ONLINE_ONLY_PREFIXES = ["approve_", "decide_"];

export function isOnlineOnly(operation: string): boolean {
  return ONLINE_ONLY.includes(operation) || ONLINE_ONLY_PREFIXES.some((p) => operation.startsWith(p));
}

const registry = new Map<string, Queueable>();

/** Called at module load by the feature that owns the operation. */
export function registerQueueable(q: Queueable): void {
  if (isOnlineOnly(q.operation)) throw new Error(`${q.operation} is online only and never queued (Spec B §8)`);
  registry.set(q.operation, q);
}

export function queueableFor(operation: string): Queueable | undefined {
  return registry.get(operation);
}

/** Test-only. */
export function __clearQueueablesForTest(): void {
  registry.clear();
}
