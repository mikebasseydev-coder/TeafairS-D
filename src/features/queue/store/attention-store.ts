// useAttentionStore (B5): the Needs attention screen's own state, the entry
// whose discard is being confirmed. Screen state only, in memory: the
// entries themselves are the shared queue store's (user ruling 2026-12-04:
// the engine lives in src/shared/network/queue, the screen in this feature).
import { create } from "zustand";
import { registerReset } from "@/shared/storage/reset-registry";

type AttentionState = {
  /** The entry waiting for "Discard for good?"; null when none. */
  confirming: string | null;
  askDiscard: (id: string) => void;
  cancelDiscard: () => void;
};

export const useAttentionStore = create<AttentionState>((set) => ({
  confirming: null,
  askDiscard: (id) => set({ confirming: id }),
  cancelDiscard: () => set({ confirming: null }),
}));

registerReset("tenant", "queue.attention", () => useAttentionStore.setState({ confirming: null }));
