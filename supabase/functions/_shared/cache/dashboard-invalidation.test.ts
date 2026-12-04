import { assertEquals } from "jsr:@std/assert@1";
import type { Rpc } from "../core/db.ts";
import { createMemoryRedisAdapter, createRedisClient, redisKeys } from "./redis.ts";
import { invalidateDashboards, invalidateDashboardsFor } from "./dashboard-invalidation.ts";

const T1 = "7eaf0000-0000-4000-8000-000000000001";
const T2 = "5eac0000-0000-4000-8000-000000000001";
const USER = "20000000-0000-0000-0000-000000000003";

async function seeded() {
  const adapter = createMemoryRedisAdapter();
  const redis = createRedisClient(adapter, { warn: () => {} });
  for (const t of [T1, T2]) await redis.setCachedJson(redisKeys.dashboard(t, USER, "TM", "today"), { generated_at: "x" });
  const has = (t: string) => adapter.keys().includes(redisKeys.dashboard(t, USER, "TM", "today"));
  return { redis, has };
}

Deno.test("invalidateDashboards clears only the named tenants and skips junk ids", async () => {
  const { redis, has } = await seeded();
  await invalidateDashboards(redis, [T1, null, "", "not-a-uuid", T1]);
  assertEquals([has(T1), has(T2)], [false, true]);
});

Deno.test("no Redis: nothing happens and nothing throws", async () => {
  await invalidateDashboards(undefined, [T1]);
  await invalidateDashboardsFor(undefined, () => Promise.reject(new Error("never called")), { orderId: "o" });
});

Deno.test("invalidateDashboardsFor asks the database for the tenant", async () => {
  const { redis, has } = await seeded();
  const calls: Array<[string, Record<string, unknown>]> = [];
  const rpc: Rpc = <T>(fn: string, args: Record<string, unknown>) => {
    calls.push([fn, args]);
    return Promise.resolve([T2] as T);
  };
  await invalidateDashboardsFor(redis, rpc, { paystackReference: "TFW-1" });
  assertEquals(calls, [["dashboard_cache_tenants", { p_order_id: null, p_paystack_reference: "TFW-1" }]]);
  assertEquals([has(T1), has(T2)], [true, false]);
});

Deno.test("a failed or odd lookup is swallowed and logs no argument", async () => {
  const { redis, has } = await seeded();
  const seen: string[] = [];
  const warn = console.warn;
  console.warn = (...a: unknown[]) => void seen.push(a.map(String).join(" "));
  try {
    await invalidateDashboardsFor(redis, () => Promise.reject(new Error("db down")), { paystackReference: "TFW-SECRET" });
    await invalidateDashboardsFor(redis, <T>() => Promise.resolve({ outcome: "x" } as T), { orderId: "o" });
    await invalidateDashboardsFor(redis, <T>() => Promise.resolve(null as T), { orderId: "o" });
  } finally {
    console.warn = warn;
  }
  assertEquals([has(T1), has(T2)], [true, true]);
  assertEquals(seen.some((s) => s.includes("TFW-SECRET")), false);
});
