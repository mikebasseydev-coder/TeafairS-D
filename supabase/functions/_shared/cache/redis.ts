// The one Redis module (CLAUDE.md "Redis architecture and guardrails"). Edge
// Functions reach Redis over HTTPS only (Upstash REST; locally the
// serverless-redis-http sidecar in docker-compose.redis.yml), so a short-lived
// isolate never opens a TCP socket. The app never talks to Redis and never
// holds its credentials.
//
// Redis holds disposable state only. PostgreSQL (with RLS) stays the record:
//   dash:{tenantId}:{userId}:{role}:{bucket}   dashboard read cache, 60 s
//   dash:{tenantId}:idx                        that tenant's cache keys (invalidation)
//   idem:paystack:{reference}                  webhook lock, 24 h (the DB unique key decides)
//   idem:sync:{tenantId}:{batchId}             offline-sync batch lock, 1 h
//   rl:otp:email:{sha256 prefix}               sign-in code emails per address
//   rl:sms:phone:{sha256 prefix}               SMS per phone number
//
// No raw email, phone, PIN, code or JWT ever goes into a key or a value; an
// address or a number is hashed by the key builder itself.
//
// Failure rules:
//   - read cache (getCachedJson, setCachedJson, invalidateTenantDashboard):
//     fail-open within 150 ms: a warning, then the caller reads PostgreSQL;
//   - locks and rate limits (acquireIdempotencyLock, checkRateLimit): a clear
//     result for a duplicate (409) or a limit (429); on a Redis error or
//     timeout they report `degraded` and let the request through, because the
//     database's unique constraints and the provider's own limits still hold.
import { Redis } from "../core/deps-redis.ts";

// ── adapter: the few Redis operations this module needs ─────────────────────
export interface RedisAdapter {
  get(key: string): Promise<string | null>;
  /** SET key value EX ex [NX]; true when written. */
  set(key: string, value: string, opts: { ex: number; nx?: boolean }): Promise<boolean>;
  del(keys: string[]): Promise<number>;
  /** INCR key; EXPIRE key window NX; TTL key, as one transaction. */
  incrWindow(key: string, windowSeconds: number): Promise<{ count: number; ttl: number }>;
  /** SADD set member; EXPIRE set ex, as one transaction. */
  indexAdd(setKey: string, member: string, ex: number): Promise<void>;
  indexMembers(setKey: string): Promise<string[]>;
}

/** The Upstash REST client behind the adapter: no retries, no JSON magic, no telemetry. */
export function createUpstashAdapter(url: string, token: string): RedisAdapter {
  const redis = new Redis({ url, token, retry: false, automaticDeserialization: false, enableTelemetry: false });
  return {
    get: (key) => redis.get<string>(key),
    set: async (key, value, { ex, nx }) => (await (nx ? redis.set(key, value, { ex, nx: true }) : redis.set(key, value, { ex }))) === "OK",
    del: (keys) => (keys.length ? redis.del(...keys) : Promise.resolve(0)),
    incrWindow: async (key, windowSeconds) => {
      const [count, , ttl] = await redis.multi().incr(key).expire(key, windowSeconds, "NX").ttl(key).exec<[number, number, number]>();
      return { count: Number(count), ttl: Number(ttl) };
    },
    indexAdd: async (setKey, member, ex) => {
      await redis.multi().sadd(setKey, member).expire(setKey, ex).exec();
    },
    indexMembers: (setKey) => redis.smembers(setKey),
  };
}

/**
 * The same interface in memory, for tests: no network, deterministic TTLs
 * through an injectable clock (milliseconds).
 */
export function createMemoryRedisAdapter(opts: { now?: () => number } = {}): RedisAdapter & {
  /** Keys still alive, for assertions. */
  keys(): string[];
} {
  const now = opts.now ?? (() => Date.now());
  const store = new Map<string, { value: string | Set<string>; expiresAt: number | null }>();
  const live = (key: string) => {
    const e = store.get(key);
    if (e && e.expiresAt !== null && e.expiresAt <= now()) {
      store.delete(key);
      return undefined;
    }
    return e;
  };
  const ttlOf = (key: string) => {
    const e = live(key);
    if (!e) return -2;
    return e.expiresAt === null ? -1 : Math.ceil((e.expiresAt - now()) / 1000);
  };
  return {
    get: (key) => {
      const e = live(key);
      return Promise.resolve(typeof e?.value === "string" ? e.value : null);
    },
    set: (key, value, { ex, nx }) => {
      if (nx && live(key)) return Promise.resolve(false);
      store.set(key, { value, expiresAt: now() + ex * 1000 });
      return Promise.resolve(true);
    },
    del: (keys) => Promise.resolve(keys.filter((k) => live(k) && store.delete(k)).length),
    incrWindow: (key, windowSeconds) => {
      const e = live(key);
      const count = (e && typeof e.value === "string" ? Number(e.value) : 0) + 1;
      store.set(key, { value: String(count), expiresAt: e?.expiresAt ?? now() + windowSeconds * 1000 });
      return Promise.resolve({ count, ttl: ttlOf(key) });
    },
    indexAdd: (setKey, member, ex) => {
      const e = live(setKey);
      const set = e && e.value instanceof Set ? e.value : new Set<string>();
      set.add(member);
      store.set(setKey, { value: set, expiresAt: now() + ex * 1000 });
      return Promise.resolve();
    },
    indexMembers: (setKey) => {
      const e = live(setKey);
      return Promise.resolve(e && e.value instanceof Set ? [...e.value] : []);
    },
    keys: () => [...store.keys()].filter((k) => live(k)),
  };
}

// ── keys ────────────────────────────────────────────────────────────────────
declare const brand: unique symbol;
type Key<K extends string> = string & { readonly [brand]: K };
export type DashboardKey = Key<"dashboard">;
export type IdempotencyKey = Key<"idempotency">;
export type RateLimitKey = Key<"rate-limit">;

export const REDIS_TTL = {
  /** The dashboard read cache; also the most setCachedJson accepts. */
  dashboardSeconds: 60,
  idempotencyPaystackSeconds: 24 * 60 * 60,
  idempotencySyncSeconds: 60 * 60,
} as const;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ROLE = /^[A-Z][A-Z_]{1,39}$/;
const BUCKET = /^[a-z0-9][a-z0-9_.-]{0,39}$/;
const PAYSTACK_REF = /^[A-Za-z0-9][A-Za-z0-9_.=-]{0,99}$/;
/** 16 hex characters (64 bits) of SHA-256: enough to tell addresses apart, never the address. */
const HASH_PREFIX_LENGTH = 16;

function part(name: string, value: string, re: RegExp): string {
  if (typeof value !== "string" || !re.test(value)) throw new TypeError(`redis key: invalid ${name}`);
  return value;
}
const uuid = (name: string, value: string) => part(name, value, UUID).toLowerCase();

/** SHA-256 of `domain:value`, hex, first 16 characters. The domain keeps an email and a phone hash apart. */
export async function hashIdentifier(domain: string, value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${domain}:${value}`));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("").slice(0, HASH_PREFIX_LENGTH);
}

const normaliseEmail = (email: string) => email.trim().toLowerCase();
/** Digits only, Nigerian local 0XXXXXXXXXX folded to 234XXXXXXXXXX, so one number has one key. */
function normalisePhone(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  return /^0\d{10}$/.test(digits) ? `234${digits.slice(1)}` : digits;
}

export const redisKeys = {
  dashboard: (tenantId: string, userId: string, role: string, bucket: string): DashboardKey =>
    `dash:${uuid("tenantId", tenantId)}:${uuid("userId", userId)}:${part("role", role, ROLE)}:${part("bucket", bucket, BUCKET)}` as DashboardKey,
  /** The set of a tenant's live dashboard keys (internal to invalidation). */
  dashboardIndex: (tenantId: string): string => `dash:${uuid("tenantId", tenantId)}:idx`,
  idempotencyPaystack: (reference: string): IdempotencyKey =>
    `idem:paystack:${part("reference", reference, PAYSTACK_REF)}` as IdempotencyKey,
  idempotencySync: (tenantId: string, batchId: string): IdempotencyKey =>
    `idem:sync:${uuid("tenantId", tenantId)}:${uuid("batchId", batchId)}` as IdempotencyKey,
  /** Hashes the address itself: callers never build this key from a raw email. */
  rateLimitOtp: async (email: string): Promise<RateLimitKey> => {
    const e = normaliseEmail(email);
    if (!e.includes("@")) throw new TypeError("redis key: invalid email");
    return `rl:otp:email:${await hashIdentifier("otp:email", e)}` as RateLimitKey;
  },
  rateLimitSms: async (phone: string): Promise<RateLimitKey> => {
    const p = normalisePhone(phone);
    if (p.length < 7) throw new TypeError("redis key: invalid phone");
    return `rl:sms:phone:${await hashIdentifier("sms:phone", p)}` as RateLimitKey;
  },
};

// ── client ──────────────────────────────────────────────────────────────────
export type LockResult =
  | { status: "acquired" }
  /**
   * Someone holds it: do not do the work twice. `processing`: still running
   * (answer 409, so the sender retries later); `done`: finished
   * (completeIdempotencyLock), so acknowledge; null: unknown.
   */
  | { status: "duplicate"; state: "processing" | "done" | null }
  /** Redis unreachable or unconfigured: go on; the database's unique key is the guard. */
  | { status: "degraded" };

export type RateLimitResult = {
  allowed: boolean;
  count: number;
  limit: number;
  remaining: number;
  retryAfterSeconds: number;
  /** Redis unreachable or unconfigured: allowed without counting. */
  degraded?: true;
};

export type RedisWarning = { event: "redis.degraded" | "redis.unconfigured"; op: string; reason: string };

export type RedisClientOptions = {
  /** Read-cache budget; at most 150 ms. */
  cacheTimeoutMs?: number;
  /** Lock and rate-limit budget. */
  guardTimeoutMs?: number;
  /** Where warnings go (default: one JSON line on console.warn). */
  warn?: (w: RedisWarning) => void;
  /** Strings to strip from any error text (the URL and token). */
  redact?: string[];
};

export type RedisClient = {
  /** False when no Redis is configured: every call is the fail-open path. */
  readonly configured: boolean;
  getCachedJson<T>(key: DashboardKey): Promise<T | null>;
  setCachedJson<T>(key: DashboardKey, value: T, ttlSeconds?: number): Promise<void>;
  invalidateTenantDashboard(tenantId: string): Promise<void>;
  acquireIdempotencyLock(key: IdempotencyKey, ttlSeconds: number): Promise<LockResult>;
  /** Marks a held lock `done` for its TTL, so later duplicates are acknowledged, not retried. */
  completeIdempotencyLock(key: IdempotencyKey, ttlSeconds: number): Promise<void>;
  /** Frees a lock after the work failed, so the provider's retry can run. */
  releaseIdempotencyLock(key: IdempotencyKey): Promise<void>;
  checkRateLimit(key: RateLimitKey, limit: number, windowSeconds: number): Promise<RateLimitResult>;
};

const LOCK_PROCESSING = "processing";
const LOCK_DONE = "done";
const MAX_CACHE_TIMEOUT_MS = 150;
/** A cached dashboard is a handful of numbers; anything bigger is a bug, not a cache entry. */
const MAX_VALUE_BYTES = 64 * 1024;

class RedisTimeout extends Error {
  override name = "RedisTimeout";
}

function within<T>(p: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    p,
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new RedisTimeout(`no answer in ${ms} ms`)), ms);
    }),
  ]).finally(() => clearTimeout(timer));
}

const defaultWarn = (w: RedisWarning) => console.warn(JSON.stringify(w));

export function createRedisClient(adapter: RedisAdapter | null, opts: RedisClientOptions = {}): RedisClient {
  const cacheMs = Math.min(opts.cacheTimeoutMs ?? MAX_CACHE_TIMEOUT_MS, MAX_CACHE_TIMEOUT_MS);
  const guardMs = opts.guardTimeoutMs ?? 300;
  const warn = opts.warn ?? defaultWarn;
  const secrets = (opts.redact ?? []).filter((s) => s.length >= 4);

  const reasonOf = (e: unknown): string => {
    let text = e instanceof Error ? `${e.name}: ${e.message}` : "error";
    for (const s of secrets) text = text.split(s).join("[redacted]");
    return text.replace(/https?:\/\/\S+/g, "[url]").slice(0, 200);
  };
  const degraded = (op: string, e: unknown) => warn({ event: "redis.degraded", op, reason: reasonOf(e) });

  /** Runs op within the budget; on any failure warns and returns the fallback. */
  async function attempt<T>(op: string, ms: number, fallback: T, fn: (a: RedisAdapter) => Promise<T>): Promise<T> {
    if (!adapter) return fallback;
    try {
      return await within(fn(adapter), ms);
    } catch (e) {
      degraded(op, e);
      return fallback;
    }
  }

  return {
    configured: adapter !== null,

    getCachedJson: <T>(key: DashboardKey) =>
      attempt<T | null>("getCachedJson", cacheMs, null, async (a) => {
        const raw = await a.get(key);
        return raw === null ? null : (JSON.parse(raw) as T);
      }),

    setCachedJson: <T>(key: DashboardKey, value: T, ttlSeconds: number = REDIS_TTL.dashboardSeconds) =>
      attempt("setCachedJson", cacheMs, undefined, async (a) => {
        const ttl = Math.max(1, Math.min(Math.floor(ttlSeconds), REDIS_TTL.dashboardSeconds));
        const raw = JSON.stringify(value);
        if (raw === undefined || raw.length > MAX_VALUE_BYTES) throw new RangeError("cache value missing or over 64 KiB");
        const tenantId = key.split(":")[1];
        await a.set(key, raw, { ex: ttl });
        // the index outlives its members by a window, so a fresh key is always listed
        await a.indexAdd(redisKeys.dashboardIndex(tenantId), key, ttl * 2);
      }),

    invalidateTenantDashboard: (tenantId: string) => {
      const index = redisKeys.dashboardIndex(tenantId); // validates before any I/O
      return attempt("invalidateTenantDashboard", cacheMs, undefined, async (a) => {
        const members = await a.indexMembers(index);
        // only this tenant's keys, even if the index were ever polluted
        const own = members.filter((k) => k.startsWith(`dash:${tenantId.toLowerCase()}:`) && k !== index);
        await a.del([...own, index]);
      });
    },

    acquireIdempotencyLock: (key: IdempotencyKey, ttlSeconds: number) =>
      attempt<LockResult>("acquireIdempotencyLock", guardMs, { status: "degraded" }, async (a) => {
        if (!Number.isInteger(ttlSeconds) || ttlSeconds < 1) throw new RangeError("lock ttl must be a positive whole number");
        if (await a.set(key, LOCK_PROCESSING, { ex: ttlSeconds, nx: true })) return { status: "acquired" };
        const held = await a.get(key);
        return { status: "duplicate", state: held === LOCK_DONE ? "done" : held === LOCK_PROCESSING ? "processing" : null };
      }),

    completeIdempotencyLock: (key: IdempotencyKey, ttlSeconds: number) =>
      attempt("completeIdempotencyLock", guardMs, undefined, async (a) => {
        if (!Number.isInteger(ttlSeconds) || ttlSeconds < 1) throw new RangeError("lock ttl must be a positive whole number");
        await a.set(key, LOCK_DONE, { ex: ttlSeconds });
      }),

    releaseIdempotencyLock: (key: IdempotencyKey) =>
      attempt("releaseIdempotencyLock", guardMs, undefined, async (a) => {
        await a.del([key]);
      }),

    checkRateLimit: (key: RateLimitKey, limit: number, windowSeconds: number) => {
      const open: RateLimitResult = { allowed: true, count: 0, limit, remaining: limit, retryAfterSeconds: 0, degraded: true };
      return attempt<RateLimitResult>("checkRateLimit", guardMs, open, async (a) => {
        if (!Number.isInteger(limit) || limit < 1 || !Number.isInteger(windowSeconds) || windowSeconds < 1) {
          throw new RangeError("rate limit and window must be positive whole numbers");
        }
        const { count, ttl } = await a.incrWindow(key, windowSeconds);
        const allowed = count <= limit;
        return {
          allowed,
          count,
          limit,
          remaining: Math.max(0, limit - count),
          retryAfterSeconds: allowed ? 0 : Math.max(1, ttl > 0 ? ttl : windowSeconds),
        };
      });
    },
  };
}

const LOCAL_HTTP_HOSTS = new Set(["127.0.0.1", "localhost", "host.docker.internal", "kong"]);
let warnedUnconfigured = false;

/**
 * The client from UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN. Never
 * throws: unset (or a plain-http URL to a remote host) gives the fail-open
 * client and one warning per isolate. Call it inside the function's module,
 * not at another module's import.
 */
export function createRedisClientFromEnv(
  env: (name: string) => string | undefined = (n) => Deno.env.get(n),
  opts: RedisClientOptions = {},
): RedisClient {
  const url = env("UPSTASH_REDIS_REST_URL")?.trim() ?? "";
  const token = env("UPSTASH_REDIS_REST_TOKEN")?.trim() ?? "";
  const warn = opts.warn ?? defaultWarn;
  let reason = "";
  if (!url || !token) reason = "UPSTASH_REDIS_REST_URL or UPSTASH_REDIS_REST_TOKEN is unset";
  else if (/REPLACE_WITH_/.test(url + token)) reason = "UPSTASH_REDIS_REST_* still hold the .env.example placeholders";
  else {
    try {
      const u = new URL(url);
      if (u.protocol !== "https:" && !(u.protocol === "http:" && LOCAL_HTTP_HOSTS.has(u.hostname))) {
        reason = "UPSTASH_REDIS_REST_URL must be https (plain http only for the local sidecar)";
      }
    } catch {
      reason = "UPSTASH_REDIS_REST_URL is not a URL";
    }
  }
  if (reason) {
    if (!warnedUnconfigured) warn({ event: "redis.unconfigured", op: "createRedisClientFromEnv", reason });
    warnedUnconfigured = true;
    return createRedisClient(null, opts);
  }
  return createRedisClient(createUpstashAdapter(url, token), { ...opts, redact: [url, token, ...(opts.redact ?? [])] });
}

/** A "<count>/<seconds>" limit from env (both positive whole numbers), else the fallback. */
export function parseRateLimit(value: string | undefined, fallback: [number, number]): [number, number] {
  const m = /^\s*(\d{1,6})\s*\/\s*(\d{1,7})\s*$/.exec(value ?? "");
  const [count, seconds] = m ? [Number(m[1]), Number(m[2])] : fallback;
  return count >= 1 && seconds >= 1 ? [count, seconds] : fallback;
}
