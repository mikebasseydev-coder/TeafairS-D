// Clears a tenant's 60 s dashboard cache after a write that changes its
// figures (B4a, D5). Called by the write's own Edge Function, only after its
// RPC succeeded, never from SQL. Fail-open like every cache call: Redis down
// or unset changes nothing, and a malformed tenant id is skipped, never thrown,
// because the write it follows has already been committed.
import type { Rpc } from "../core/db.ts";
import type { RedisClient } from "./redis.ts";

export async function invalidateDashboards(
  redis: RedisClient | undefined,
  tenantIds: Iterable<string | null | undefined>,
): Promise<void> {
  if (!redis) return;
  const ids = new Set([...tenantIds].filter((t): t is string => typeof t === "string" && t !== ""));
  for (const id of ids) {
    try {
      await redis.invalidateTenantDashboard(id);
    } catch {
      // the key builder refused the id (not a UUID): nothing was cached under it
    }
  }
}

/**
 * For the system and public callers that hold no user JWT (web-checkout,
 * process-payment): the tenant comes from the database, by the order placed
 * or the Paystack reference settled (dashboard_cache_tenants, service_role
 * only). A failed lookup is logged without its arguments and swallowed.
 */
export async function invalidateDashboardsFor(
  redis: RedisClient | undefined,
  rpc: Rpc,
  by: { orderId?: string | null; paystackReference?: string | null },
): Promise<void> {
  if (!redis) return;
  let tenants: unknown;
  try {
    tenants = await rpc<unknown>("dashboard_cache_tenants", {
      p_order_id: by.orderId ?? null,
      p_paystack_reference: by.paystackReference ?? null,
    });
  } catch {
    console.warn("dashboard.invalidation_lookup_failed");
    return;
  }
  // anything but an array of ids is ignored: the write before this is committed
  await invalidateDashboards(redis, Array.isArray(tenants) ? tenants : []);
}
