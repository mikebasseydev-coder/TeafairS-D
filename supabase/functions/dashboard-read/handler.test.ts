import { assertEquals } from "jsr:@std/assert@1";
import type { Rpc } from "../_shared/core/db.ts";
import { mapPostgresError } from "../_shared/core/errors.ts";
import { createMemoryRedisAdapter, createRedisClient, type RedisClient, redisKeys } from "../_shared/cache/redis.ts";
import { createDashboardReadHandler } from "./handler.ts";

const TENANT = "7eaf0000-0000-4000-8000-000000000001";
const OTHER = "5eac0000-0000-4000-8000-000000000001";
const USER = "20000000-0000-0000-0000-000000000003";
const REPLY = { generated_at: "2026-12-03T09:00:00Z", bucket: "today", role: "TM", sales: { total: "3500.00", orders: 2 } };

type Call = [string, Record<string, unknown>];

function setup(opts: {
  membership?: { tenant_id: string; profile_id: string; role: string } | "refused";
  redis?: RedisClient;
  claimsTenant?: string;
} = {}) {
  const calls: Call[] = [];
  const membership = opts.membership ?? { tenant_id: TENANT, profile_id: USER, role: "TM" };
  const rpc: Rpc = <T>(fn: string, args: Record<string, unknown>) => {
    calls.push([fn, args]);
    if (fn === "assert_live_membership") {
      if (membership === "refused") {
        return Promise.reject(mapPostgresError({ code: "42501", message: "not an active member of the selected tenant" }));
      }
      return Promise.resolve({ ...membership, tenant_user_id: "50000000-0000-0000-0000-000000000003" } as T);
    }
    return Promise.resolve({ ...REPLY, bucket: args.p_bucket } as T);
  };
  const adapter = createMemoryRedisAdapter();
  const redis = opts.redis ?? createRedisClient(adapter);
  const handler = createDashboardReadHandler({
    verifyToken: () =>
      Promise.resolve({ sub: USER, role: "authenticated", app_metadata: { active_tenant_id: opts.claimsTenant ?? TENANT, tenant_role: "TM" } }),
    rpcFor: () => rpc,
    redis,
  });
  return { handler, calls, adapter };
}

const post = (handler: (r: Request) => Promise<Response>, body: unknown) =>
  handler(new Request("http://x", { method: "POST", body: JSON.stringify(body), headers: { Authorization: "Bearer tok" } }));

Deno.test("a miss reads the RPC and caches it; the next read is a hit with the same generated_at", async () => {
  const { handler, calls, adapter } = setup();
  const first = await (await post(handler, { bucket: "today" })).json();
  assertEquals(first.cache, "miss");
  assertEquals(first.sales, REPLY.sales);
  assertEquals(calls.map((c) => c[0]), ["assert_live_membership", "get_field_manager_dashboard"]);
  assertEquals(calls[1][1], { p_bucket: "today" });
  assertEquals(adapter.keys().includes(redisKeys.dashboard(TENANT, USER, "TM", "today")), true);

  const second = await (await post(handler, { bucket: "today" })).json();
  assertEquals(second.cache, "hit");
  assertEquals(second.generated_at, REPLY.generated_at);
  // the membership check runs on every read, the aggregate only on the miss
  assertEquals(calls.map((c) => c[0]), ["assert_live_membership", "get_field_manager_dashboard", "assert_live_membership"]);
});

Deno.test("each bucket has its own entry", async () => {
  const { handler, calls } = setup();
  await post(handler, { bucket: "today" });
  const r = await (await post(handler, { bucket: "7d" })).json();
  assertEquals(r.cache, "miss");
  assertEquals(r.bucket, "7d");
  assertEquals(calls.filter((c) => c[0] === "get_field_manager_dashboard").length, 2);
});

Deno.test("the key comes from the live membership, never from the claims or the body", async () => {
  // claims and body both name another tenant; the database says TEAFAIR
  const { handler, adapter } = setup({ claimsTenant: OTHER });
  const res = await post(handler, { bucket: "today", tenant_id: OTHER });
  assertEquals(res.status, 200);
  const keys = adapter.keys().filter((k) => !k.endsWith(":idx"));
  assertEquals(keys, [redisKeys.dashboard(TENANT, USER, "TM", "today")]);
});

Deno.test("a refused membership reads no cache and runs no aggregate", async () => {
  const reads: string[] = [];
  const inner = createRedisClient(createMemoryRedisAdapter());
  const spy: RedisClient = {
    ...inner,
    getCachedJson: (k) => {
      reads.push(k);
      return inner.getCachedJson(k);
    },
  };
  const { handler, calls } = setup({ membership: "refused", redis: spy });
  const res = await post(handler, { bucket: "today" });
  assertEquals(res.status, 403);
  assertEquals(reads, []);
  assertEquals(calls.map((c) => c[0]), ["assert_live_membership"]);
});

Deno.test("a disabled member's cached figure is never served", async () => {
  const redis = createRedisClient(createMemoryRedisAdapter());
  const live = setup({ redis });
  await post(live.handler, { bucket: "today" }); // cached while ACTIVE
  const gone = setup({ membership: "refused", redis });
  const res = await post(gone.handler, { bucket: "today" });
  assertEquals(res.status, 403);
  assertEquals(JSON.stringify(await res.json()).includes("3500"), false);
});

Deno.test("Redis down gives the same answer, from the database every time", async () => {
  const { handler, calls } = setup({ redis: createRedisClient(null) });
  const a = await (await post(handler, { bucket: "today" })).json();
  const b = await (await post(handler, { bucket: "today" })).json();
  assertEquals([a.cache, b.cache], ["miss", "miss"]);
  assertEquals(a.sales, b.sales);
  assertEquals(calls.filter((c) => c[0] === "get_field_manager_dashboard").length, 2);
});

Deno.test("an unknown bucket is refused before any RPC", async () => {
  const { handler, calls } = setup();
  const res = await post(handler, { bucket: "week" });
  assertEquals(res.status >= 400 && res.status < 500, true);
  assertEquals(calls, []);
});

Deno.test("GET is refused", async () => {
  const { handler } = setup();
  const res = await handler(new Request("http://x", { method: "GET", headers: { Authorization: "Bearer tok" } }));
  assertEquals(res.status, 405);
});
