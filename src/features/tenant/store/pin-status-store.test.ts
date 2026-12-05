import { runResets } from "@/shared/storage/reset-registry";
import { selectLoadedFor, selectUnlockedFor, usePinStatusStore } from "./pin-status-store";

describe("usePinStatusStore is per tenant (device check 2.8)", () => {
  afterEach(() => runResets("tenant"));

  it("one tenant's unlock never counts for another, even before the tenant reset", () => {
    usePinStatusStore.getState().setStatus({ tenantId: "teafair", tenantUserId: "tu-1", pinSet: true, lockedUntil: null });
    usePinStatusStore.getState().unlock();
    const s = usePinStatusStore.getState();
    expect(selectUnlockedFor("teafair")(s)).toBe(true);
    // the new claims are out, the reset has not run yet
    expect(selectUnlockedFor("sureach")(s)).toBe(false);
    expect(selectLoadedFor("sureach")(s)).toBe(false);
    expect(selectUnlockedFor(null)(s)).toBe(false);
  });

  it("a fresh status starts locked", () => {
    usePinStatusStore.getState().setStatus({ tenantId: "teafair", tenantUserId: "tu-1", pinSet: true, lockedUntil: null });
    usePinStatusStore.getState().unlock();
    usePinStatusStore.getState().setStatus({ tenantId: "sureach", tenantUserId: "tu-2", pinSet: true, lockedUntil: null });
    expect(selectUnlockedFor("sureach")(usePinStatusStore.getState())).toBe(false);
  });
});
