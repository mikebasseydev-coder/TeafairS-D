// A screen hears a realtime change as a nudge to read again (B5b). Nudges
// are folded together (one read per burst), the subscription follows the
// active tenant and closes when the screen goes, and a missing tenant or a
// failed subscription simply leaves the screen on its slower poll.
import { useEffect, useRef } from "react";
import { log } from "../observability/log";
import { subscribe, type RealtimeTable } from "./realtime";

export const NUDGE_FOLD_MS = 400;
/** With realtime on, a live read polls only as a fallback. */
export const REALTIME_FALLBACK_POLL_MS = 60_000;

export function useRealtimeNudge(
  spec: { table: RealtimeTable; tenantId: string | null; filter?: { column: string; value: string } } | null,
  onNudge: () => void,
): void {
  const nudge = useRef(onNudge);
  useEffect(() => {
    nudge.current = onNudge;
  }, [onNudge]);
  const table = spec?.table;
  const tenantId = spec?.tenantId ?? null;
  const column = spec?.filter?.column;
  const value = spec?.filter?.value;
  useEffect(() => {
    if (!table || !tenantId) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let off: (() => void) | null = null;
    try {
      off = subscribe({
        table,
        tenantId,
        filter: column && value ? { column, value } : undefined,
        onChange: () => {
          if (timer) return;
          timer = setTimeout(() => {
            timer = null;
            nudge.current();
          }, NUDGE_FOLD_MS);
        },
      });
    } catch {
      log.info("realtime.not_subscribed", { table });
    }
    return () => {
      if (timer) clearTimeout(timer);
      off?.();
    };
  }, [table, tenantId, column, value]);
}
