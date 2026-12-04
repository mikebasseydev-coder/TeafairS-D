import { assertEquals } from "jsr:@std/assert@1";
import type { Rpc } from "../_shared/core/db.ts";
import { mapPostgresError } from "../_shared/core/errors.ts";
import { createMemoryRedisAdapter, createRedisClient, type RedisClient, redisKeys } from "../_shared/cache/redis.ts";
import { createRestockReadHandler, RESTOCK_BUCKET } from "./handler.ts";

const TENANT = "7eaf0000-0000-4000-8000-000000000001";
const OTHER = "5eac0000-0000-4000-8000-000000000001";
const USER = "22000000-0000-0000-0000-000000000003";
const REPLY = {
  generated_at: "2026-12-04T09:00:00Z",
  role: "RETAIL_SHOP_OWNER",
  shops: 2,
  buy_again: [{ sku: "TEA-1", name: "Tiger tea", last_qty: "3", last_ordered_on: "2026-12-03", price: "1000.00" }],
  invoices: [{ ref: "8200ABCD", delivered_on: "2026-12-02", total: "5000.00", items: 2, paid: true }],
};

type Call = [string, Record<string, unknown>];

function setup(opts: {
  membership?: { tenant_id: string; profile_id: string; role: string } | "refused";
  redis?: RedisClient;
  claimsTenant?: string;
} = {}) {
  const calls: Call[] = [];
  const membership = opts.membership ?? { tenant_id: TENANT, profile_id: USER, role: "RETAIL_SHOP_OWNER" };
  const rpc: Rpc = <T>(fn: string, args: Record<string, unknown>) => {
    calls.push([fn, args]);
    if (fn === "assert_live_membership") {
      if (membership === "refused") {
        return Promise.reject(mapPostgresError({ code: "42501", message: "not an active member of the selected tenant" }));
      }
      return Promise.resolve({ ...membership, tenant_user_id: "52000000-0000-0000-0000-000000000003" } as T);
    }
    return Promise.resolve(REPLY as T);
  };
  const adapter = createMemoryRedisAdapter();
  const redis = opts.redis ?? createRedisClient(adapter);
  const handler = createRestockReadHandler({
    verifyToken: () =>
      Promise.resolve({
        sub: USER,
        role: "authenticated",
        app_metadata: { active_tenant_id: opts.claimsTenant ?? TENANT, tenant_role: "RETAIL_SHOP_OWNER" },
      }),
    rpcFor: () => rpc,
    redis,
  });
  return { handler, calls, adapter };
}

const post = (handler: (r: Request) => Promise<Response>, body: unknown) =>
  handler(new Request("http://x", { method: "POST", body: JSON.stringify(body), headers: { Authorization: "Bearer tok" } }));

Deno.test("a miss reads the RPC and caches it; the next read is a hit with the same generated_at", async () => {
  const { handler, calls, adapter } = setup();
  const first = await (await post(handler, {})).json();
  assertEquals(first.cache, "miss");
  assertEquals(first.buy_again, REPLY.buy_again);
  assertEquals(calls.map((c) => c[0]), ["assert_live_membership", "get_buyer_restock"]);
  assertEquals(calls[1][1], {});
  assertEquals(adapter.keys().includes(redisKeys.dashboard(TENANT, USER, "RETAIL_SHOP_OWNER", RESTOCK_BUCKET)), true);

  const second = await (await post(handler, {})).json();
  assertEquals(second.cache, "hit");
  assertEquals(second.generated_at, REPLY.generated_at);
  // the membership check runs on every read, the list only on the miss
  assertEquals(calls.map((c) => c[0]), ["assert_live_membership", "get_buyer_restock", "assert_live_membership"]);
});

Deno.test("the key comes from the live membership, never from the claims or the body", async () => {
  const { handler, adapter } = setup({ claimsTenant: OTHER });
  const res = await post(handler, { tenant_id: OTHER });
  assertEquals(res.status, 200);
  const keys = adapter.keys().filter((k) => !k.endsWith(":idx"));
  assertEquals(keys, [redisKeys.dashboard(TENANT, USER, "RETAIL_SHOP_OWNER", RESTOCK_BUCKET)]);
});

Deno.test("TEAFAIR and SUREACH never share an entry", async () => {
  const redis = createRedisClient(createMemoryRedisAdapter());
  const t1 = setup({ redis });
  await post(t1.handler, {});
  const t2 = setup({ redis, membership: { tenant_id: OTHER, profile_id: USER, role: "RETAIL_SHOP_OWNER" } });
  const r = await (await post(t2.handler, {})).json();
  assertEquals(r.cache, "miss");
});

Deno.test("a refused membership reads no cache and runs no list", async () => {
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
  const res = await post(handler, {});
  assertEquals(res.status, 403);
  assertEquals(reads, []);
  assertEquals(calls.map((c) => c[0]), ["assert_live_membership"]);
});

Deno.test("a disabled owner's cached list is never served", async () => {
  const redis = createRedisClient(createMemoryRedisAdapter());
  const live = setup({ redis });
  await post(live.handler, {});
  const gone = setup({ membership: "refused", redis });
  const res = await post(gone.handler, {});
  assertEquals(res.status, 403);
  assertEquals(JSON.stringify(await res.json()).includes("Tiger"), false);
});

Deno.test("Redis down gives the same answer, from the database every time", async () => {
  const { handler, calls } = setup({ redis: createRedisClient(null) });
  const a = await (await post(handler, {})).json();
  const b = await (await post(handler, {})).json();
  assertEquals([a.cache, b.cache], ["miss", "miss"]);
  assertEquals(calls.filter((c) => c[0] === "get_buyer_restock").length, 2);
});

Deno.test("GET is refused", async () => {
  const { handler } = setup();
  const res = await handler(new Request("http://x", { method: "GET", headers: { Authorization: "Bearer tok" } }));
  assertEquals(res.status, 405);
});
