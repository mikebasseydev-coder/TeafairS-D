// B8b — a depot dispatches a confirmed cash or transfer trade order. The
// database consumes the stock, draws the shop owner's 6-digit code and returns
// it here once; this gateway emails it to the owner's verified address and
// answers with neither the code nor the address. Queueable (Spec B §8): a
// replay of the same key sends nothing and says so (delivery_code_sent
// false); recovery is a new code through trade-delivery-code.
import { z } from "../_shared/core/deps.ts";
import { userGateway, type UserGatewayDeps } from "../_shared/core/gateway.ts";
import { idempotencyKey } from "../_shared/core/validate.ts";
import type { RedisClient } from "../_shared/cache/redis.ts";
import { invalidateDashboards } from "../_shared/cache/dashboard-invalidation.ts";
import type { TradeCodeSender } from "../_shared/trade/code-email.ts";
import { type IssuedCode, sendIssuedCode } from "../_shared/trade/issued.ts";

const schema = z.object({
  idempotency_key: idempotencyKey,
  order_id: z.string().uuid(),
  tracking_reference: z.string().max(100).optional(),
});

export type TradeOrderDispatchDeps = UserGatewayDeps & {
  sendCode: TradeCodeSender;
  /** Must equal the Vault secret `gateway_secret`. */
  gatewaySecret: string;
  /** The tenant's dashboard cache is cleared after a dispatch. */
  redis?: RedisClient;
};

export function createTradeOrderDispatchHandler(deps: TradeOrderDispatchDeps): (req: Request) => Promise<Response> {
  return userGateway(schema, async ({ caller, body, rpc }) => {
    const r = await rpc<IssuedCode>("dispatch_trade_order", {
      p_idempotency_key: body.idempotency_key,
      p_order_id: body.order_id,
      p_tracking_reference: body.tracking_reference ?? null,
      p_gateway_proof: deps.gatewaySecret,
    });
    const sent = await sendIssuedCode(r, deps.sendCode);
    await invalidateDashboards(deps.redis, [caller.activeTenantId]);
    return { ...sent, status: "IN_TRANSIT" };
  }, deps);
}
