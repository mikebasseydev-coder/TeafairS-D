// The remembered PIN unlock (user ruling 2026-12-09). Android kills the app
// in the background; on a cold start the PIN was checked on the server again,
// so in Airplane Mode nothing opened. A successful online unlock is now
// remembered per user and tenant in Tier 1 (expo-secure-store) for 12 hours:
// a cold start inside that window opens straight in, online or offline (a
// tenant switch in a running app still asks for the PIN); after
// it the PIN needs a connection again. Only the unlock time is kept, never a
// PIN or anything derived from one, and the server still checks every write.
// Sign-out forgets every remembered unlock.
import { registerReset } from "@/shared/storage/reset-registry";
import { secureGet, secureRemove, secureSet } from "@/shared/storage/secure";

export const UNLOCK_WINDOW_MS = 12 * 60 * 60 * 1000;
const KEY = "pin-unlocks";

type Unlocks = Record<string, number>;

const slot = (userId: string, tenantId: string) => `${userId}:${tenantId}`;

/** Whether an unlock at `at` still opens the app at `now`: inside the window, and never from the future (a clock moved back). */
export function unlockStillValid(at: unknown, now: number): boolean {
  return typeof at === "number" && Number.isFinite(at) && at <= now && now - at < UNLOCK_WINDOW_MS;
}

/** The map with the expired entries dropped. */
export function pruneUnlocks(all: Unlocks, now: number): Unlocks {
  return Object.fromEntries(Object.entries(all).filter(([, at]) => unlockStillValid(at, now)));
}

async function read(): Promise<Unlocks> {
  try {
    const raw = await secureGet(KEY);
    const v = raw ? (JSON.parse(raw) as unknown) : null;
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Unlocks) : {};
  } catch {
    return {};
  }
}

export async function rememberUnlock(userId: string, tenantId: string, now = Date.now()): Promise<void> {
  const all = pruneUnlocks(await read(), now);
  all[slot(userId, tenantId)] = now;
  await secureSet(KEY, JSON.stringify(all));
}

export async function rememberedUnlock(userId: string, tenantId: string, now = Date.now()): Promise<boolean> {
  return unlockStillValid((await read())[slot(userId, tenantId)], now);
}

// Only a cold start is spared the PIN (the ruling's case): once this app
// process has passed one PIN gate, a tenant switch asks for that tenant's PIN
// as before (device check 2.8).
let coldStart = true;

/** True until the first PIN gate of this process is passed (or spared). */
export function isColdStartGate(): boolean {
  return coldStart;
}
export function markGatePassed(): void {
  coldStart = false;
}
/** Test-only. */
export function __resetColdStartForTest(): void {
  coldStart = true;
}

export async function forgetUnlocks(): Promise<void> {
  await secureRemove(KEY);
}

registerReset("session", "tenant.pin-unlocks", () => {
  void forgetUnlocks();
});
