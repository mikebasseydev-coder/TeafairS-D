// What the shell header shows about the offline queue (Spec B §4.3, §8): how
// many writes wait to send and how many need attention. The queue itself (B4)
// writes these counts; B3 reads them for the header and to refuse a tenant
// switch while writes wait (§9.4). Counts only: no entry, key or payload.
import { create } from "zustand";
import { registerReset } from "@/shared/storage/reset-registry";

export type QueueCounts = { pending: number; attention: number };

type QueueStatusState = QueueCounts & { setCounts: (c: QueueCounts) => void };

export const useQueueStatusStore = create<QueueStatusState>((set) => ({
  pending: 0,
  attention: 0,
  setCounts: ({ pending, attention }) => set({ pending, attention }),
}));

export const selectPending = (s: QueueStatusState) => s.pending;
export const selectAttention = (s: QueueStatusState) => s.attention;

// Each tenant has its own queue (Tier 2 tenant); its counts leave with it.
registerReset("tenant", "network.queue-status", () => useQueueStatusStore.setState({ pending: 0, attention: 0 }));
