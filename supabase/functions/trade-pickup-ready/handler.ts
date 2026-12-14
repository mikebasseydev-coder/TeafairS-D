// B9 — the shop owner puts a paid SHOP_PICKUP order on the counter. The
// database opens the handover (refused until Finance cleared the transfer),
// draws the collector's 6-digit code and returns it here once; this gateway
// emails it to the premise retailer's verified address, worded for a pickup,
// and answers with neither the code nor the address. The owner later types
// the code the collector reads out through trade-delivery-confirm, which
// releases the shop's stock credit and handling fee. Online only: a replay
// sends nothing (recovery is a new code through trade-delivery-code).
import { z } from "../_shared/core/deps.ts";
import { userGateway, type UserGatewayDeps } from "../_shared/core/gateway.ts";
import { idempotencyKey } from "../_shared/core/validate.ts";
import type { TradeCodeSender } from "../_shared/trade/code-email.ts";
import { type IssuedCode, sendIssuedCode } from "../_shared/trade/issued.ts";

const schema = z.object({ idempotency_key: idempotencyKey, order_id: z.string().uuid() });

export type TradePickupReadyDeps = UserGatewayDeps & {
  sendCode: TradeCodeSender;
  /** Must equal the Vault secret `gateway_secret`. */
  gatewaySecret: string;
};

export function createTradePickupReadyHandler(deps: TradePickupReadyDeps): (req: Request) => Promise<Response> {
  return userGateway(schema, async ({ body, rpc }) => {
    const r = await rpc<IssuedCode>("ready_shop_pickup", {
      p_idempotency_key: body.idempotency_key,
      p_order_id: body.order_id,
      p_gateway_proof: deps.gatewaySecret,
    });
    const sent = await sendIssuedCode(r, deps.sendCode);
    return { ...sent, status: "READY_FOR_PICKUP" };
  }, deps);
}
