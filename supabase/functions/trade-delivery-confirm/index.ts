import { liveUserGatewayDeps } from "../_shared/core/gateway.ts";
import { observe } from "../_shared/core/observability.ts";
import { createRedisClientFromEnv } from "../_shared/cache/redis.ts";
import { createTradeDeliveryConfirmHandler } from "./handler.ts";

Deno.serve(observe("trade-delivery-confirm", createTradeDeliveryConfirmHandler({
  ...liveUserGatewayDeps(),
  redis: createRedisClientFromEnv(),
})));
