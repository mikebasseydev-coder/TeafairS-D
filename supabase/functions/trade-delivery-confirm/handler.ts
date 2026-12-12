// B8b — the deliverer types the 6-digit code the shop owner reads out. A
// wrong or locked code comes back from the RPC as data, so its counter
// commits (A5 R5), and becomes a 422 here. Online only: a fresh key per try,
// because the stored request omits the code (Spec B §8).
import { z } from "../_shared/core/deps.ts";
import { GatewayError } from "../_shared/core/errors.ts";
import { userGateway, type UserGatewayDeps } from "../_shared/core/gateway.ts";
import { idempotencyKey } from "../_shared/core/validate.ts";
import type { RedisClient } from "../_shared/cache/redis.ts";
import { invalidateDashboards } from "../_shared/cache/dashboard-invalidation.ts";

const schema = z.object({
  idempotency_key: idempotencyKey,
  order_id: z.string().uuid(),
  code: z.string().regex(/^\d{6}$/),
});

export type TradeDeliveryConfirmDeps = UserGatewayDeps & { redis?: RedisClient };

type Confirmed =
  | { confirmed: true }
  | { confirmed: false; reason: "INVALID" | "LOCKED"; attempts_remaining?: number; locked_until?: string | null };

export function createTradeDeliveryConfirmHandler(deps: TradeDeliveryConfirmDeps): (req: Request) => Promise<Response> {
  return userGateway(schema, async ({ caller, body, rpc }) => {
    const r = await rpc<Confirmed>("confirm_trade_delivery", {
      p_idempotency_key: body.idempotency_key,
      p_order_id: body.order_id,
      p_code: body.code,
    });
    if (!r.confirmed) {
      if (r.reason === "LOCKED") {
        throw new GatewayError(422, "LOCKED", "Too many wrong codes. Try again in 30 minutes.", {
          locked_until: r.locked_until ?? null,
        });
      }
      throw new GatewayError(422, "WRONG_CODE", "That delivery code is not right.", {
        attempts_remaining: r.attempts_remaining ?? null,
      });
    }
    await invalidateDashboards(deps.redis, [caller.activeTenantId]);
    return { order_id: body.order_id, confirmed: true };
  }, deps);
}
