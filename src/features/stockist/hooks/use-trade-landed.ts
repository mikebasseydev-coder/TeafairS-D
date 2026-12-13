// The STOCKIST's queued writes (B8b): confirm, refuse and dispatch, chained per
// order. When one lands, every stockist read on screen is read again, so the
// order moves to its next stage and the Stock tab's "held for orders" and
// "available" follow it at once (Redmi 14C, 2026-12-13), not at the next poll.
import { useEffect, useMemo, useRef } from "react";
import type { QueuedMutation } from "@/shared/network/queue/queue-model";
import { selectEntries, useQueueStore } from "@/shared/network/queue/queue-store";
import type { QueueStatus } from "@/shared/network/queue/queue-tone";
import { tradeGroup } from "../services/stockist-service";

export const TRADE_OPS = new Set(["confirm_trade_order", "refuse_trade_order", "trade-order-dispatch"]);

/** The stockist's own queue entries, oldest first. */
export function useTradeEntries(): QueuedMutation[] {
  const entries = useQueueStore(selectEntries);
  return useMemo(() => entries.filter((e) => TRADE_OPS.has(e.operation)), [entries]);
}

/** The newest queued write of each order, by order id. */
export function queuedByOrder(entries: readonly Pick<QueuedMutation, "group" | "status">[]): Record<string, QueueStatus> {
  const out: Record<string, QueueStatus> = {};
  for (const e of entries) {
    const id = e.group?.startsWith("trade:") ? e.group.slice("trade:".length) : null;
    if (id && e.group === tradeGroup(id)) out[id] = e.status;
  }
  return out;
}

/** Calls `refresh` each time another of the stockist's queued writes (from useTradeEntries) lands. */
export function useTradeLanded(entries: readonly QueuedMutation[], refresh: () => void): void {
  const landed = entries.filter((e) => e.status === "DONE").length;
  const seen = useRef(landed);
  useEffect(() => {
    if (landed > seen.current) refresh();
    seen.current = landed;
  }, [landed, refresh]);
}
