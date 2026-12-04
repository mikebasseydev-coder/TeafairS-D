// Spec A §3.6 — Paystack webhook. Four checks, in order, before any RPC:
// signature → replay window → Verify API → at-most-once (in the RPC).
// Non-2xx means "retry" to Paystack, so only real failures return one.
import { z } from "../_shared/core/deps.ts";
import type { Rpc } from "../_shared/core/db.ts";
import { errorResponse, GatewayError } from "../_shared/core/errors.ts";
import { json } from "../_shared/core/http.ts";
import type { VerifyTransaction } from "../_shared/payments/paystack.ts";
import { applyRefunds, settleVerified } from "../_shared/payments/settle.ts";
import type { ListRefunds } from "../_shared/payments/paystack-refunds.ts";
import { eventTime, withinReplayWindow } from "./replay-window.ts";
import { paystackSignatureValid } from "./signature.ts";
import { type IdempotencyKey, type RedisClient, REDIS_TTL, redisKeys } from "../_shared/cache/redis.ts";
import { invalidateDashboardsFor } from "../_shared/cache/dashboard-invalidation.ts";

/** The lock key, or null for a reference the key builder refuses (then no lock: the RPC decides). */
function lockKeyFor(reference: string): IdempotencyKey | null {
  try {
    return redisKeys.idempotencyPaystack(reference);
  } catch {
    return null;
  }
}

export type ProcessPaymentDeps = {
  secretKey: string;
  verifyTransaction: VerifyTransaction;
  listRefunds: ListRefunds;
  rpc: Rpc;
  now: () => Date;
  /**
   * Redis lock `idem:paystack:{reference}` (24 h) around a charge.success, so
   * Paystack's duplicate deliveries do not each call Verify and the RPC. An
   * optimisation only: the RPC's at-most-once rule stays the truth, and with
   * Redis absent or down the webhook runs exactly as before. Also clears the
   * tenant's 60 s dashboard cache after a settlement or an applied refund (B4a).
   */
  redis?: RedisClient;
};

const chargeEvent = z.object({
  event: z.literal("charge.success"),
  data: z.object({
    reference: z.string().min(1),
    paid_at: z.string().nullish(),
    created_at: z.string().nullish(),
  }).passthrough(),
});
const refundEvent = z.object({
  event: z.literal("refund.processed"),
  data: z.object({ transaction_reference: z.string().min(1) }).passthrough(),
});
const webhook = z.discriminatedUnion("event", [chargeEvent, refundEvent]);

const acknowledged = (outcome: string) => json(200, { received: true, outcome });

function parseWebhook(raw: string) {
  try {
    return webhook.safeParse(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function createProcessPaymentHandler(deps: ProcessPaymentDeps): (req: Request) => Promise<Response> {
  return async (req) => {
    try {
      if (req.method !== "POST") throw new GatewayError(405, "METHOD_NOT_ALLOWED", "Use POST.");

      // 1. signature over the raw bytes — parsing first would break it
      const raw = await req.text();
      if (!(await paystackSignatureValid(raw, req.headers.get("x-paystack-signature"), deps.secretKey))) {
        throw new GatewayError(401, "INVALID_SIGNATURE", "Invalid signature.");
      }

      const parsed = parseWebhook(raw);
      if (!parsed?.success) return acknowledged("ignored");

      // refund.processed carries no refund id and has no replay window: re-read
      // the refunds from Paystack by transaction reference; the RPC is idempotent.
      if (parsed.data.event === "refund.processed") {
        const reference = parsed.data.data.transaction_reference;
        const refunds = await deps.listRefunds({ reference });
        const counts = await applyRefunds(deps.rpc, "webhook", refunds, reference);
        // non-2xx so Paystack retries; the writer is at-most-once per refund id
        if (counts.error) throw new GatewayError(502, "REFUND_APPLY_FAILED", "A refund could not be applied.");
        if (counts.refunded) await invalidateDashboardsFor(deps.redis, deps.rpc, { paystackReference: reference });
        return acknowledged(counts.refunded ? "refunded" : "none_processed");
      }
      const { event, data } = parsed.data;

      // 2. replay window; stale events are recorded and left for the sweep
      const at = eventTime(data);
      if (!withinReplayWindow(at, deps.now())) {
        await deps.rpc("record_stale_paystack_webhook", {
          p_event: event,
          p_reference: data.reference,
          p_event_time: at?.toISOString() ?? null,
        });
        return acknowledged("stale");
      }

      // duplicate deliveries: settled already -> 200 (no more retries); still
      // running -> 409, so Paystack retries after the first one has finished
      const lockKey = deps.redis ? lockKeyFor(data.reference) : null;
      const lock = lockKey ? await deps.redis!.acquireIdempotencyLock(lockKey, REDIS_TTL.idempotencyPaystackSeconds) : null;
      if (lock?.status === "duplicate") {
        if (lock.state === "done") return acknowledged("duplicate");
        throw new GatewayError(409, "WEBHOOK_IN_PROGRESS", "This payment event is already being processed.");
      }
      const held = lock?.status === "acquired" ? lockKey : null;

      try {
        // 3. source confirmation — the webhook body's amount is never trusted
        const tx = await deps.verifyTransaction(data.reference);
        if (tx.reference !== data.reference) {
          throw new GatewayError(502, "PAYSTACK_MISMATCH", "Paystack verified a different reference.");
        }

        // 4. at most once, inside the RPC
        const result = await settleVerified(deps.rpc, event, tx);
        if (held) await deps.redis!.completeIdempotencyLock(held, REDIS_TTL.idempotencyPaystackSeconds);
        // B4a: the settlement is committed; a paid order moves the tenant's dashboard
        await invalidateDashboardsFor(deps.redis, deps.rpc, { paystackReference: tx.reference });
        return acknowledged(result.outcome);
      } catch (e) {
        // free the lock so Paystack's retry (this reply is non-2xx) runs at once
        if (held) await deps.redis!.releaseIdempotencyLock(held);
        throw e;
      }
    } catch (e) {
      return errorResponse(e);
    }
  };
}
