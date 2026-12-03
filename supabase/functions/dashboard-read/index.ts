import { liveUserGatewayDeps } from "../_shared/core/gateway.ts";
import { createRedisClientFromEnv } from "../_shared/cache/redis.ts";
import { observe } from "../_shared/core/observability.ts";
import { createDashboardReadHandler } from "./handler.ts";

// user-flavoured: the caller's JWT on every RPC; Redis is a 60 s read cache only
Deno.serve(observe("dashboard-read", createDashboardReadHandler({
  ...liveUserGatewayDeps(),
  redis: createRedisClientFromEnv(),
})));
