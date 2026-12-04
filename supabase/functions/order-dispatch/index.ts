import { liveUserGatewayDeps } from "../_shared/core/gateway.ts";
import { requireEnv } from "../_shared/core/env.ts";
import { generateDeliveryPin } from "../_shared/fulfilment/code.ts";
import { messageRouterFromEnv } from "../_shared/messaging/router.ts";
import { createOrderDispatchHandler } from "./handler.ts";
import { observe } from "../_shared/core/observability.ts";
import { createRedisClientFromEnv } from "../_shared/cache/redis.ts";

// Must equal the Vault secret `gateway_secret` (see .env.example)
const gatewaySecret = requireEnv("GATEWAY_SECRET");

Deno.serve(observe("order-dispatch", createOrderDispatchHandler({
  ...liveUserGatewayDeps(),
  sendMessage: messageRouterFromEnv(),
  generatePin: generateDeliveryPin,
  gatewaySecret,
  redis: createRedisClientFromEnv(),
})));
