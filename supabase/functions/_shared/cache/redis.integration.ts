// The Redis layer through the real @upstash/redis client, against the local
// sidecar (docker-compose.redis.yml). Not a unit test: run it on purpose.
//
//   pnpm redis:up
//   deno test --node-modules-dir=none --allow-net --allow-env supabase/functions/_shared/cache/redis.integration.ts
//
// UPSTASH_REDIS_REST_URL / _TOKEN default to the sidecar; it refuses anything
// that is not on this machine, so it can never write to a real Upstash.
import { assert, assertEquals } from "jsr:@std/assert@1";
import { createRedisClientFromEnv, createUpstashAdapter, REDIS_TTL, redisKeys } from "./redis.ts";

const URL_ = Deno.env.get("UPSTASH_REDIS_REST_URL") || "http://127.0.0.1:8079";
const TOKEN = Deno.env.get("UPSTASH_REDIS_REST_TOKEN") || "teafair-local-redis-token";
if (!["127.0.0.1", "localhost"].includes(new URL(URL_).hostname)) {
  throw new Error("redis.integration.ts runs against the local sidecar only");
}
const env = (n: string) => ({ UPSTASH_REDIS_REST_URL: URL_, UPSTASH_REDIS_REST_TOKEN: TOKEN } as Record<string, string>)[n];
const TEAFAIR = "7eaf0000-0000-4000-8000-000000000001";
const SUREACH = "5eac0000-0000-4000-8000-000000000001";
const user = () => crypto.randomUUID();

Deno.test("the dashboard cache round-trips with a 60 s TTL and invalidates per tenant", async () => {
  const warnings: unknown[] = [];
  const redis = createRedisClientFromEnv(env, { warn: (w) => warnings.push(w) });
  assertEquals(redis.configured, true);
  const u = user();
  const t = redisKeys.dashboard(TEAFAIR, u, "TM", "today");
  const s = redisKeys.dashboard(SUREACH, u, "TM", "today");
  await redis.setCachedJson(t, { orders: 3 });
  await redis.setCachedJson(s, { orders: 7 });
  assertEquals(await redis.getCachedJson(t), { orders: 3 });

  const raw = createUpstashAdapter(URL_, TOKEN);
  const ttl = (await raw.incrWindow(`test:ttl-probe:${u}`, 5)).ttl; // proves EXPIRE NX + TTL in MULTI
  assert(ttl > 0 && ttl <= 5);

  await redis.invalidateTenantDashboard(TEAFAIR);
  assertEquals(await redis.getCachedJson(t), null);
  assertEquals(await redis.getCachedJson(s), { orders: 7 });
  await redis.invalidateTenantDashboard(SUREACH);
  assertEquals(warnings, []);
});

Deno.test("SET NX EX lets one of three concurrent requests in", async () => {
  const redis = createRedisClientFromEnv(env);
  const key = redisKeys.idempotencyPaystack(`T${Date.now()}`);
  const results = await Promise.all([1, 2, 3].map(() => redis.acquireIdempotencyLock(key, REDIS_TTL.idempotencyPaystackSeconds)));
  assertEquals(results.map((r) => r.status).sort(), ["acquired", "duplicate", "duplicate"]);
  await redis.releaseIdempotencyLock(key);
  assertEquals((await redis.acquireIdempotencyLock(key, 60)).status, "acquired");
  await redis.releaseIdempotencyLock(key);
});

Deno.test("the rate limit counts in Redis and refuses past the limit", async () => {
  const redis = createRedisClientFromEnv(env);
  const key = await redisKeys.rateLimitOtp(`it-${crypto.randomUUID()}@rtm.local`);
  const r = [];
  for (let i = 0; i < 3; i++) r.push(await redis.checkRateLimit(key, 2, 30));
  assertEquals(r.map((x) => x.allowed), [true, true, false]);
  assert(r[2].retryAfterSeconds > 0 && r[2].retryAfterSeconds <= 30);
  assertEquals(r.some((x) => x.degraded), false);
});

Deno.test("a wrong token degrades cleanly and the warning carries neither the URL nor the token", async () => {
  const warnings: { reason: string }[] = [];
  const bad = createRedisClientFromEnv(
    (n) => (n === "UPSTASH_REDIS_REST_TOKEN" ? "wrong-token-value" : env(n)),
    { warn: (w) => warnings.push(w) },
  );
  assertEquals(await bad.getCachedJson(redisKeys.dashboard(TEAFAIR, user(), "TM", "today")), null);
  assertEquals((await bad.acquireIdempotencyLock(redisKeys.idempotencyPaystack("T1"), 60)).status, "degraded");
  assert(warnings.length >= 2);
  for (const w of warnings) assert(!w.reason.includes("wrong-token-value") && !w.reason.includes("8079"), w.reason);
});
