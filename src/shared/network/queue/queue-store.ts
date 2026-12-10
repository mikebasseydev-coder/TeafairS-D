// useQueueStore (Spec B §5, §8): the offline queue's entries, persisted in
// the active tenant's encrypted MMKV instance (`u-<userId>.t-<tenantId>`), so
// a write queued under TEAFAIR stays in TEAFAIR's namespace and is never
// sent under SUREACH. A tenant switch detaches it (the entries stay on the
// phone, encrypted) and the runtime rebinds it to the new tenant. It lives in
// shared, not a feature, because every feature enqueues (user ruling
// 2026-12-04); the Needs attention screen is the queue feature's.
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { createBindableStorage } from "../../storage/bindable-storage";
import { registerReset } from "../../storage/reset-registry";
import {
  applyOutcome,
  countsFor,
  discardEntry,
  dueNow,
  pruneDone,
  recoverEntries,
  retryEntry,
  type QueueSession,
  type QueuedMutation,
  type SendOutcome,
} from "./queue-model";
import { useQueueStatusStore } from "./queue-status-store";

export const queueStorage = createBindableStorage();

type QueueState = {
  entries: QueuedMutation[];
  /** Whose queue this is (not persisted); null while unbound. */
  session: QueueSession | null;
  /** The namespace the store is bound to (not persisted). */
  boundTo: string | null;
  add: (e: QueuedMutation) => void;
  markInFlight: (ids: string[]) => void;
  settle: (id: string, outcome: SendOutcome, now: number, rand: number) => void;
  retry: (id: string, now: number) => void;
  discard: (id: string, now: number) => void;
  prune: (now: number) => void;
  /** Waive every pending backoff (a reconnect, a return to the foreground). */
  wake: (now: number) => void;
  /** After a rehydrate: repair, then mark who owns the queue. */
  markBound: (ns: string, session: QueueSession, now: number) => void;
};

export const useQueueStore = create<QueueState>()(
  persist(
    (set) => ({
      entries: [],
      session: null,
      boundTo: null,
      add: (e) => set((s) => ({ entries: [...s.entries, e] })),
      markInFlight: (ids) => set((s) => ({ entries: s.entries.map((e) => (ids.includes(e.id) ? { ...e, status: "IN_FLIGHT" } : e)) })),
      settle: (id, outcome, now, rand) => set((s) => ({ entries: applyOutcome(s.entries, id, outcome, now, rand) })),
      retry: (id, now) => set((s) => ({ entries: retryEntry(s.entries, id, now) })),
      discard: (id, now) => set((s) => ({ entries: discardEntry(s.entries, id, now) })),
      prune: (now) =>
        set((s) => {
          const entries = pruneDone(s.entries, now);
          return entries === s.entries ? s : { entries };
        }),
      wake: (now) =>
        set((s) => {
          const entries = dueNow(s.entries, now);
          return entries === s.entries ? s : { entries };
        }),
      markBound: (boundTo, session, now) => set((s) => ({ boundTo, session, entries: recoverEntries(s.entries, now) })),
    }),
    {
      name: "network.queue",
      storage: createJSONStorage(() => queueStorage.storage),
      partialize: (s) => ({ entries: s.entries }),
      skipHydration: true,
    },
  ),
);

export const selectEntries = (s: QueueState) => s.entries;

// The header and the "Waiting to send" tile read the counts store; keep it in step.
useQueueStore.subscribe((s, prev) => {
  if (s.entries === prev.entries && s.session === prev.session) return;
  useQueueStatusStore.getState().setCounts(countsFor(s.entries, s.session));
});

// A tenant reset detaches: the tenant's queue stays in its own namespace.
registerReset("tenant", "network.queue", () => {
  queueStorage.unbind();
  useQueueStore.setState({ entries: [], session: null, boundTo: null });
});
