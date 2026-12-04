// Slice B4a (plan §4.2, D3–D5): the field-manager dashboard, through a 60 s
// Redis cache. A user gateway: the caller's JWT is forwarded on every RPC and
// the secret key is never used.
//
// 1. assert_live_membership() on the caller's JWT, before any cache read: a
//    member who was disabled or moved never gets a cached figure (D4). The
//    cache key is built from its reply (the database's tenant, profile and
//    role), never from the claims or the body.
// 2. A hit is returned as cached, with its own generated_at.
// 3. A miss runs get_field_manager_dashboard on the caller's JWT, caches it
//    for 60 s and returns it. Redis down or unset: every read is a miss.
import { z } from "../_shared/core/deps.ts";
import { userGateway, type UserGatewayDeps } from "../_shared/core/gateway.ts";
import { type RedisClient, redisKeys } from "../_shared/cache/redis.ts";

export const BUCKETS = ["today", "7d", "30d"] as const;

const schema = z.object({ bucket: z.enum(BUCKETS) });

type LiveMembership = { tenant_id: string; profile_id: string; tenant_user_id: string; role: string };
type Dashboard = Record<string, unknown> & { generated_at: string };

export type DashboardReadDeps = UserGatewayDeps & { redis: RedisClient };

export function createDashboardReadHandler(deps: DashboardReadDeps): (req: Request) => Promise<Response> {
  return userGateway(schema, async ({ body, rpc }) => {
    const me = await rpc<LiveMembership>("assert_live_membership", {});
    const key = redisKeys.dashboard(me.tenant_id, me.profile_id, me.role, body.bucket);

    const cached = await deps.redis.getCachedJson<Dashboard>(key);
    if (cached) return { ...cached, cache: "hit" };

    const fresh = await rpc<Dashboard>("get_field_manager_dashboard", { p_bucket: body.bucket });
    await deps.redis.setCachedJson(key, fresh);
    return { ...fresh, cache: "miss" };
  }, deps);
}
