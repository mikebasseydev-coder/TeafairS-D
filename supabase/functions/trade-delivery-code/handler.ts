// B8b — a new delivery code for a trade order out for delivery (at most 3 an
// hour; the old code stops working; a lock stays). Online only: a fresh key
// per try (Spec B §8). The code is emailed to the owner's verified address and
// never returned.
import { z } from "../_shared/core/deps.ts";
import { userGateway, type UserGatewayDeps } from "../_shared/core/gateway.ts";
import { idempotencyKey } from "../_shared/core/validate.ts";
import type { TradeCodeSender } from "../_shared/trade/code-email.ts";
import { type IssuedCode, sendIssuedCode } from "../_shared/trade/issued.ts";

const schema = z.object({ idempotency_key: idempotencyKey, order_id: z.string().uuid() });

export type TradeDeliveryCodeDeps = UserGatewayDeps & {
  sendCode: TradeCodeSender;
  /** Must equal the Vault secret `gateway_secret`. */
  gatewaySecret: string;
};

export function createTradeDeliveryCodeHandler(deps: TradeDeliveryCodeDeps): (req: Request) => Promise<Response> {
  return userGateway(schema, async ({ body, rpc }) => {
    const r = await rpc<IssuedCode>("resend_trade_delivery_code", {
      p_idempotency_key: body.idempotency_key,
      p_order_id: body.order_id,
      p_gateway_proof: deps.gatewaySecret,
    });
    return sendIssuedCode(r, deps.sendCode);
  }, deps);
}
