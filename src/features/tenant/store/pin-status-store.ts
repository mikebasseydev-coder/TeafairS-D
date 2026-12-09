// usePinStatusStore (§5.2.2, G8): the active membership's PIN state from the
// server, and whether this session has passed the gate. Memory; reset on a
// tenant switch, because each membership has its own PIN. The state names the
// tenant it was read for: between the new claims and the tenant reset, a
// switch would otherwise show one tenant's unlock under the other's shell
// (device check 2.8, 2026-11-30), so readers go through `selectPinFor`.
import { create } from "zustand";
import { registerReset } from "@/shared/storage/reset-registry";

type PinStatusState = {
  loaded: boolean;
  /** The active tenant the status was read for (from the claims at read time). */
  tenantId: string | null;
  tenantUserId: string | null;
  pinSet: boolean;
  lockedUntil: string | null;
  attemptsRemaining: number | null;
  unlocked: boolean;
  setStatus: (s: { tenantId: string; tenantUserId: string; pinSet: boolean; lockedUntil: string | null }) => void;
  setAttempts: (attemptsRemaining: number | null, lockedUntil: string | null) => void;
  unlock: () => void;
  /** A remembered unlock (pin-unlock-memory) opens this tenant without the server. */
  restoreUnlock: (tenantId: string) => void;
};

const empty = { loaded: false, tenantId: null, tenantUserId: null, pinSet: false, lockedUntil: null, attemptsRemaining: null, unlocked: false };

export const usePinStatusStore = create<PinStatusState>((set) => ({
  ...empty,
  setStatus: (s) => set({ ...empty, loaded: true, ...s }),
  setAttempts: (attemptsRemaining, lockedUntil) => set({ attemptsRemaining, lockedUntil }),
  unlock: () => set({ unlocked: true, pinSet: true, attemptsRemaining: null, lockedUntil: null }),
  restoreUnlock: (tenantId) => set({ ...empty, loaded: true, tenantId, pinSet: true, unlocked: true }),
}));

/** Loaded and unlocked count only for the tenant the status was read for. */
export const selectLoadedFor = (tenantId: string | null) => (s: PinStatusState) => s.loaded && !!tenantId && s.tenantId === tenantId;
export const selectUnlockedFor = (tenantId: string | null) => (s: PinStatusState) => s.unlocked && !!tenantId && s.tenantId === tenantId;

export const selectIsLocked = (now: number) => (s: PinStatusState) => s.lockedUntil !== null && Date.parse(s.lockedUntil) > now;

registerReset("tenant", "tenant.pin-status", () => usePinStatusStore.setState(empty));
