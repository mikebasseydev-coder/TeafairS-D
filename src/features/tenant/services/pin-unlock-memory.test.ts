// The remembered PIN unlock (user ruling 2026-12-09): 12 hours, per user and
// tenant, the time only.
import { __resetColdStartForTest, isColdStartGate, markGatePassed, pruneUnlocks, rememberedUnlock, rememberUnlock, forgetUnlocks, unlockStillValid, UNLOCK_WINDOW_MS } from "./pin-unlock-memory";

const mockStore = new Map<string, string>();
jest.mock("@/shared/storage/secure", () => ({
  secureGet: async (k: string) => mockStore.get(k) ?? null,
  secureSet: async (k: string, v: string) => void mockStore.set(k, v),
  secureRemove: async (k: string) => void mockStore.delete(k),
}));

const U = "11111111-1111-4111-8111-111111111111";
const T1 = "22222222-2222-4222-8222-222222222222";
const T2 = "33333333-3333-4333-8333-333333333333";
const NOW = Date.parse("2026-12-09T08:00:00Z");

beforeEach(() => mockStore.clear());

describe("the remembered PIN unlock", () => {
  it("opens for 12 hours, and never from a time in the future", () => {
    expect(unlockStillValid(NOW, NOW)).toBe(true);
    expect(unlockStillValid(NOW - UNLOCK_WINDOW_MS + 1, NOW)).toBe(true);
    expect(unlockStillValid(NOW - UNLOCK_WINDOW_MS, NOW)).toBe(false);
    expect(unlockStillValid(NOW + 60_000, NOW)).toBe(false);
    expect(unlockStillValid("1", NOW)).toBe(false);
    expect(unlockStillValid(undefined, NOW)).toBe(false);
  });

  it("is per tenant: one tenant's unlock never opens another", async () => {
    await rememberUnlock(U, T1, NOW);
    expect(await rememberedUnlock(U, T1, NOW + 60_000)).toBe(true);
    expect(await rememberedUnlock(U, T2, NOW + 60_000)).toBe(false);
    expect(await rememberedUnlock(U, T1, NOW + UNLOCK_WINDOW_MS)).toBe(false);
  });

  it("keeps only the time, never a PIN, and drops expired entries when it writes", async () => {
    await rememberUnlock(U, T1, NOW - UNLOCK_WINDOW_MS - 1);
    await rememberUnlock(U, T2, NOW);
    expect(JSON.parse(mockStore.get("pin-unlocks") ?? "{}")).toEqual({ [`${U}:${T2}`]: NOW });
    expect(pruneUnlocks({ a: NOW, b: NOW - UNLOCK_WINDOW_MS }, NOW)).toEqual({ a: NOW });
  });

  it("sign-out forgets every unlock", async () => {
    await rememberUnlock(U, T1, NOW);
    await forgetUnlocks();
    expect(await rememberedUnlock(U, T1, NOW)).toBe(false);
  });

  it("spares only the cold start: once a gate is passed, a tenant switch asks again", () => {
    __resetColdStartForTest();
    expect(isColdStartGate()).toBe(true);
    markGatePassed();
    expect(isColdStartGate()).toBe(false);
  });
});
