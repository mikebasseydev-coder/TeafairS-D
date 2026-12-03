// useDashboardStore (B4a): the last reply per period, in memory only. The
// cached figures live in Redis for 60 s; the app keeps nothing on disk, so a
// figure never outlives the session (no buyer contact or lender identity is
// in it either way). Each entry names the tenant it was read for: between new
// claims and the tenant reset, one tenant's figures must never show under the
// other's shell (the same rule as the PIN status store).
import { create } from "zustand";
import type { AppError } from "@/shared/network/errors";
import { registerReset } from "@/shared/storage/reset-registry";
import type { Bucket, DashboardView } from "../services/dashboard-reply";

export type DashboardEntry = {
  tenantId: string;
  view: DashboardView | null;
  error: AppError | null;
  loading: boolean;
  /** When this device received the reply (ms); the age shown comes from generated_at. */
  receivedAt: number | null;
};

type DashboardState = {
  entries: Partial<Record<Bucket, DashboardEntry>>;
  start: (tenantId: string, bucket: Bucket) => void;
  succeed: (tenantId: string, bucket: Bucket, view: DashboardView, at: number) => void;
  fail: (tenantId: string, bucket: Bucket, error: AppError) => void;
  /** Device offline: drop every figure, so nothing stale shows (Redmi check, 2026-12-03). */
  clear: () => void;
};

const blank = (tenantId: string): DashboardEntry => ({ tenantId, view: null, error: null, loading: false, receivedAt: null });

export const useDashboardStore = create<DashboardState>((set) => ({
  entries: {},
  start: (tenantId, bucket) =>
    set((s) => {
      const prev = s.entries[bucket];
      const kept = prev && prev.tenantId === tenantId ? prev : blank(tenantId);
      return { entries: { ...s.entries, [bucket]: { ...kept, loading: true } } };
    }),
  succeed: (tenantId, bucket, view, at) =>
    set((s) => ({ entries: { ...s.entries, [bucket]: { tenantId, view, error: null, loading: false, receivedAt: at } } })),
  fail: (tenantId, bucket, error) =>
    set((s) => {
      const prev = s.entries[bucket];
      // a refused refresh keeps the last figures of the same tenant, marked with
      // the error; a network failure drops them, so nothing stale shows offline
      const kept = prev && prev.tenantId === tenantId && error.code !== "NETWORK" ? prev : blank(tenantId);
      return { entries: { ...s.entries, [bucket]: { ...kept, error, loading: false } } };
    }),
  clear: () => set({ entries: {} }),
}));

/** The entry for this tenant and period, or undefined (another tenant's entry never counts). */
export const selectEntry = (tenantId: string | null, bucket: Bucket) => (s: DashboardState) => {
  const e = s.entries[bucket];
  return e && tenantId && e.tenantId === tenantId ? e : undefined;
};

registerReset("tenant", "dashboard.home", () => useDashboardStore.setState({ entries: {} }));
