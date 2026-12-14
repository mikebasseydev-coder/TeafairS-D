// The retailer's queued orders (B9): when one lands, Today and Orders read
// again at once, so the new order shows its stage now, not at the next poll.
import { useEffect, useMemo, useRef } from "react";
import type { QueuedMutation } from "@/shared/network/queue/queue-model";
import { selectEntries, useQueueStore } from "@/shared/network/queue/queue-store";

/** The retailer's own queued orders, oldest first. */
export function usePremiseEntries(): QueuedMutation[] {
  const entries = useQueueStore(selectEntries);
  return useMemo(() => entries.filter((e) => e.operation === "place_premise_order"), [entries]);
}

/** Calls `refresh` each time another queued order lands; returns how many still wait. */
export function usePremiseLanded(refresh: () => void): number {
  const entries = usePremiseEntries();
  const landed = entries.filter((e) => e.status === "DONE").length;
  const seen = useRef(landed);
  useEffect(() => {
    if (landed > seen.current) refresh();
    seen.current = landed;
  }, [landed, refresh]);
  return entries.filter((e) => e.status === "PENDING" || e.status === "IN_FLIGHT").length;
}
