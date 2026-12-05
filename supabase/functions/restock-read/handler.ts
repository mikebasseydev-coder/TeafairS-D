// Slice B4d (user go-ahead 2026-12-04): the shop owner's buy-again list and
// recent invoices, through a 60 s Redis cache. A user gateway: the caller's
// JWT is forwarded on every RPC and the secret key is never used.
//
// 1. assert_live_membership() on the caller's JWT, before any cache read: an
//    owner who was disabled or switched tenant never gets a cached list. The
//    cache key is built from its reply (the database's tenant, profile and
//    role), never from the claims or the body.
// 2. A hit is returned as cached, with its own generated_at.
// 3. A miss runs get_buyer_restock on the caller's JWT (which checks the role
//    and the shops itself), caches it for 60 s and returns it. Redis down or
//    unset: every read is a miss.
// The active orders and the Monvelo codes are read live by the app, never here.
import { z } from "../_shared/core/deps.ts";
import { userGateway, type UserGatewayDeps } from "../_shared/core/gateway.ts";
import { type RedisClient, redisKeys } from "../_shared/cache/redis.ts";

/** The cache bucket of this read: one entry per tenant, person and role. */
export const RESTOCK_BUCKET = "restock";

const schema = z.object({});

type LiveMembership = { tenant_id: string; profile_id: string; tenant_user_id: string; role: string };
type Restock = Record<string, unknown> & { generated_at: string };

export type RestockReadDeps = UserGatewayDeps & { redis: RedisClient };

export function createRestockReadHandler(deps: RestockReadDeps): (req: Request) => Promise<Response> {
  return userGateway(schema, async ({ rpc }) => {
    const me = await rpc<LiveMembership>("assert_live_membership", {});
    const key = redisKeys.dashboard(me.tenant_id, me.profile_id, me.role, RESTOCK_BUCKET);

    const cached = await deps.redis.getCachedJson<Restock>(key);
    if (cached) return { ...cached, cache: "hit" };

    const fresh = await rpc<Restock>("get_buyer_restock", {});
    await deps.redis.setCachedJson(key, fresh);
    return { ...fresh, cache: "miss" };
  }, deps);
}
