// The Redis layer, in memory: no network, no Docker, a hand-driven clock.
import { assert, assertEquals, assertMatch, assertNotEquals, assertThrows } from "jsr:@std/assert@1";
import {
  createMemoryRedisAdapter,
  createRedisClient,
  createRedisClientFromEnv,
  type RedisAdapter,
  type RedisWarning,
  redisKeys,
  REDIS_TTL,
} from "./redis.ts";

const TEAFAIR = "7eaf0000-0000-4000-8000-000000000001";
const SUREACH = "5eac0000-0000-4000-8000-000000000001";
const USER = "9dd37bdf-1bf3-4299-a5f0-516cb35a4498";

function setup() {
  let t = 1_000_000;
  const adapter = createMemoryRedisAdapter({ now: () => t });
  const warnings: RedisWarning[] = [];
  const redis = createRedisClient(adapter, { warn: (w) => warnings.push(w) });
  return { adapter, redis, warnings, advance: (seconds: number) => (t += seconds * 1000) };
}

/** An adapter whose every call fails, or never answers. */
function brokenAdapter(mode: "throw" | "hang"): RedisAdapter {
  const fail = () =>
    mode === "throw"
      ? Promise.reject(new Error("connect failed to https://eu1-secret.upstash.io with token tok_SECRET_123"))
      : new Promise<never>(() => {});
  return { get: fail, set: fail, del: fail, incrWindow: fail, indexAdd: fail, indexMembers: fail };
}

// ── keys ────────────────────────────────────────────────────────────────────
Deno.test("dashboard keys carry the tenant: TEAFAIR and SUREACH never collide", () => {
  const a = redisKeys.dashboard(TEAFAIR, USER, "TM", "today");
  const b = redisKeys.dashboard(SUREACH, USER, "TM", "today");
  assertEquals(a, `dash:${TEAFAIR}:${USER}:TM:today`);
  assertNotEquals(a, b);
  assert(b.startsWith(`dash:${SUREACH}:`));
  assertEquals(redisKeys.idempotencySync(TEAFAIR, USER), `idem:sync:${TEAFAIR}:${USER}`);
  assertNotEquals(redisKeys.idempotencySync(TEAFAIR, USER), redisKeys.idempotencySync(SUREACH, USER));
});

Deno.test("key builders refuse anything that is not a tenant id, a role or a bucket", () => {
  assertThrows(() => redisKeys.dashboard("TEAFAIR", USER, "TM", "today"), TypeError);
  assertThrows(() => redisKeys.dashboard(TEAFAIR, "ada@example.com", "TM", "today"), TypeError);
  assertThrows(() => redisKeys.dashboard(TEAFAIR, USER, "tm; DEL *", "today"), TypeError);
  assertThrows(() => redisKeys.dashboard(TEAFAIR, USER, "TM", "ada@example.com"), TypeError);
  assertThrows(() => redisKeys.idempotencySync(TEAFAIR, "batch-1"), TypeError);
  assertThrows(() => redisKeys.idempotencyPaystack("ref with spaces"), TypeError);
  assertEquals(redisKeys.idempotencyPaystack("MV-ABCDEFGH-1"), "idem:paystack:MV-ABCDEFGH-1");
});

Deno.test("rate-limit keys hold a SHA-256 prefix, never the address or the number", async () => {
  const email = await redisKeys.rateLimitOtp("Ada.Obi@Example.com ");
  assertMatch(email, /^rl:otp:email:[0-9a-f]{16}$/);
  assert(!email.toLowerCase().includes("ada") && !email.includes("example"));
  // one address, one key, however it is typed
  assertEquals(email, await redisKeys.rateLimitOtp("ada.obi@example.com"));
  assertNotEquals(email, await redisKeys.rateLimitOtp("ada.obi2@example.com"));

  const phone = await redisKeys.rateLimitSms("+234 803 123 4567");
  assertMatch(phone, /^rl:sms:phone:[0-9a-f]{16}$/);
  assert(!phone.includes("4567"));
  assertEquals(phone, await redisKeys.rateLimitSms("08031234567"));
});

// ── read cache ──────────────────────────────────────────────────────────────
Deno.test("a cached dashboard lives 60 s, and no longer than 60 s", async () => {
  const { redis, advance } = setup();
  const key = redisKeys.dashboard(TEAFAIR, USER, "TM", "today");
  await redis.setCachedJson(key, { orders: 4, value: "48000.00" });
  assertEquals(await redis.getCachedJson(key), { orders: 4, value: "48000.00" });
  advance(59);
  assertEquals(await redis.getCachedJson(key), { orders: 4, value: "48000.00" });
  advance(1);
  assertEquals(await redis.getCachedJson(key), null);

  // a longer TTL is clamped to the 60 s rule
  await redis.setCachedJson(key, { orders: 5 }, 3600);
  advance(REDIS_TTL.dashboardSeconds);
  assertEquals(await redis.getCachedJson(key), null);
});

Deno.test("invalidateTenantDashboard clears that tenant's keys only", async () => {
  const { redis, adapter } = setup();
  const t1 = redisKeys.dashboard(TEAFAIR, USER, "TM", "today");
  const t2 = redisKeys.dashboard(TEAFAIR, USER, "TM", "week");
  const s1 = redisKeys.dashboard(SUREACH, USER, "TM", "today");
  for (const k of [t1, t2, s1]) await redis.setCachedJson(k, { n: 1 });

  await redis.invalidateTenantDashboard(TEAFAIR);
  assertEquals(await redis.getCachedJson(t1), null);
  assertEquals(await redis.getCachedJson(t2), null);
  assertEquals(await redis.getCachedJson(s1), { n: 1 });
  assertEquals(adapter.keys().filter((k) => k.includes(TEAFAIR)), []);

  // a polluted index never reaches another tenant
  await adapter.indexAdd(redisKeys.dashboardIndex(TEAFAIR), s1, 60);
  await redis.invalidateTenantDashboard(TEAFAIR);
  assertEquals(await redis.getCachedJson(s1), { n: 1 });
});

Deno.test("an oversized cache value is not written, and the caller is not failed", async () => {
  const { redis, warnings } = setup();
  const key = redisKeys.dashboard(TEAFAIR, USER, "TM", "today");
  await redis.setCachedJson(key, { blob: "x".repeat(70 * 1024) });
  assertEquals(await redis.getCachedJson(key), null);
  assertEquals(warnings.map((w) => w.op), ["setCachedJson"]);
});

// ── idempotency locks ───────────────────────────────────────────────────────
Deno.test("acquireIdempotencyLock (SET NX EX) lets one request in and blocks the duplicate until the TTL", async () => {
  const { redis, advance } = setup();
  const key = redisKeys.idempotencyPaystack("T1234567890");
  const [first, second] = await Promise.all([
    redis.acquireIdempotencyLock(key, REDIS_TTL.idempotencyPaystackSeconds),
    redis.acquireIdempotencyLock(key, REDIS_TTL.idempotencyPaystackSeconds),
  ]);
  assertEquals([first.status, second.status].sort(), ["acquired", "duplicate"]);
  advance(REDIS_TTL.idempotencyPaystackSeconds - 1);
  assertEquals((await redis.acquireIdempotencyLock(key, 60)).status, "duplicate");
  advance(1);
  assertEquals((await redis.acquireIdempotencyLock(key, 60)).status, "acquired");
});

Deno.test("a duplicate learns whether the work is still running or done", async () => {
  const { redis, advance } = setup();
  const key = redisKeys.idempotencyPaystack("T42");
  await redis.acquireIdempotencyLock(key, REDIS_TTL.idempotencyPaystackSeconds);
  assertEquals(await redis.acquireIdempotencyLock(key, 60), { status: "duplicate", state: "processing" });
  await redis.completeIdempotencyLock(key, REDIS_TTL.idempotencyPaystackSeconds);
  assertEquals(await redis.acquireIdempotencyLock(key, 60), { status: "duplicate", state: "done" });
  advance(REDIS_TTL.idempotencyPaystackSeconds);
  assertEquals((await redis.acquireIdempotencyLock(key, 60)).status, "acquired");
});

Deno.test("a released lock lets the provider's retry run at once", async () => {
  const { redis } = setup();
  const key = redisKeys.idempotencySync(TEAFAIR, USER);
  assertEquals((await redis.acquireIdempotencyLock(key, REDIS_TTL.idempotencySyncSeconds)).status, "acquired");
  await redis.releaseIdempotencyLock(key);
  assertEquals((await redis.acquireIdempotencyLock(key, REDIS_TTL.idempotencySyncSeconds)).status, "acquired");
});

// ── rate limits ─────────────────────────────────────────────────────────────
Deno.test("checkRateLimit allows the limit, refuses the next with a retry time, and resets after the window", async () => {
  const { redis, advance } = setup();
  const key = await redisKeys.rateLimitOtp("ada@example.com");
  for (let i = 1; i <= 3; i++) {
    const r = await redis.checkRateLimit(key, 3, 900);
    assertEquals([r.allowed, r.count, r.remaining], [true, i, 3 - i]);
  }
  advance(300);
  const refused = await redis.checkRateLimit(key, 3, 900);
  assertEquals([refused.allowed, refused.remaining, refused.retryAfterSeconds], [false, 0, 600]);
  advance(600);
  const fresh = await redis.checkRateLimit(key, 3, 900);
  assertEquals([fresh.allowed, fresh.count], [true, 1]);
});

Deno.test("each address has its own window", async () => {
  const { redis } = setup();
  const a = await redisKeys.rateLimitOtp("a@example.com");
  const b = await redisKeys.rateLimitOtp("b@example.com");
  await redis.checkRateLimit(a, 1, 60);
  assertEquals((await redis.checkRateLimit(a, 1, 60)).allowed, false);
  assertEquals((await redis.checkRateLimit(b, 1, 60)).allowed, true);
});

// ── failure ─────────────────────────────────────────────────────────────────
Deno.test("read cache fails open when Redis throws, and the warning carries no URL or token", async () => {
  const warnings: RedisWarning[] = [];
  const redis = createRedisClient(brokenAdapter("throw"), {
    warn: (w) => warnings.push(w),
    redact: ["tok_SECRET_123"],
  });
  const key = redisKeys.dashboard(TEAFAIR, USER, "TM", "today");
  assertEquals(await redis.getCachedJson(key), null);
  await redis.setCachedJson(key, { n: 1 });
  await redis.invalidateTenantDashboard(TEAFAIR);
  assertEquals(warnings.map((w) => [w.event, w.op]), [
    ["redis.degraded", "getCachedJson"],
    ["redis.degraded", "setCachedJson"],
    ["redis.degraded", "invalidateTenantDashboard"],
  ]);
  for (const w of warnings) {
    assert(!w.reason.includes("tok_SECRET_123") && !w.reason.includes("upstash.io"), w.reason);
  }
});

Deno.test("read cache gives up within 150 ms when Redis hangs", async () => {
  const redis = createRedisClient(brokenAdapter("hang"), { cacheTimeoutMs: 10_000, warn: () => {} });
  const started = performance.now();
  assertEquals(await redis.getCachedJson(redisKeys.dashboard(TEAFAIR, USER, "TM", "today")), null);
  const took = performance.now() - started;
  assert(took < 400, `took ${took} ms`); // the budget is capped at 150 ms; slack for a busy test runner
});

Deno.test("locks and rate limits report degraded, not a crash, when Redis is down", async () => {
  const redis = createRedisClient(brokenAdapter("hang"), { guardTimeoutMs: 20, warn: () => {} });
  assertEquals(await redis.acquireIdempotencyLock(redisKeys.idempotencyPaystack("T1"), 60), { status: "degraded" });
  const r = await redis.checkRateLimit(await redisKeys.rateLimitOtp("a@example.com"), 5, 900);
  assertEquals([r.allowed, r.degraded], [true, true]);
});

Deno.test("with no Redis configured, every call is the fail-open path and one warning names the variable only", async () => {
  const warnings: RedisWarning[] = [];
  const redis = createRedisClientFromEnv(() => undefined, { warn: (w) => warnings.push(w) });
  assertEquals(redis.configured, false);
  assertEquals(await redis.getCachedJson(redisKeys.dashboard(TEAFAIR, USER, "TM", "today")), null);
  assertEquals((await redis.acquireIdempotencyLock(redisKeys.idempotencyPaystack("T1"), 60)).status, "degraded");
  assertEquals((await redis.checkRateLimit(await redisKeys.rateLimitOtp("a@example.com"), 1, 60)).allowed, true);
  assert(warnings.length <= 1);
});

Deno.test("a plain-http Redis URL is accepted only for the local sidecar", () => {
  const env = (url: string) => (n: string) => ({ UPSTASH_REDIS_REST_URL: url, UPSTASH_REDIS_REST_TOKEN: "t0ken" } as Record<string, string>)[n];
  const quiet = { warn: () => {} };
  assertEquals(createRedisClientFromEnv(env("http://evil.example.com"), quiet).configured, false);
  assertEquals(createRedisClientFromEnv(env("not a url"), quiet).configured, false);
  assertEquals(createRedisClientFromEnv(env("https://REPLACE_WITH_UPSTASH_ENDPOINT.upstash.io"), quiet).configured, false);
  assertEquals(createRedisClientFromEnv(env("http://host.docker.internal:8079"), quiet).configured, true);
  assertEquals(createRedisClientFromEnv(env("https://eu1-x.upstash.io"), quiet).configured, true);
});
