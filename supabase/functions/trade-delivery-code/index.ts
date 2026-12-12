import { liveUserGatewayDeps } from "../_shared/core/gateway.ts";
import { requireEnv } from "../_shared/core/env.ts";
import { observe } from "../_shared/core/observability.ts";
import { tradeCodeSenderFromEnv } from "../_shared/trade/code-email-env.ts";
import { createTradeDeliveryCodeHandler } from "./handler.ts";

// Must equal the Vault secret `gateway_secret` (see .env.example)
const gatewaySecret = requireEnv("GATEWAY_SECRET");

Deno.serve(observe("trade-delivery-code", createTradeDeliveryCodeHandler({
  ...liveUserGatewayDeps(),
  sendCode: tradeCodeSenderFromEnv(),
  gatewaySecret,
})));
