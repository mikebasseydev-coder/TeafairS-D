// The live Transfers tab (B8c): FINANCE_OFFICER and TENANT_ADMIN. Read live
// through get_trade_payments_to_clear; a clearance is online only, a fresh key
// per try, and the list is read again once it lands. B8d: a realtime nudge
// (trade_live_signals: a new order, a clearance, a release) reads it again, so
// new transfers and Cleared today arrive without a pull; it is also read on
// every focus, and polls only as a fallback.
import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { useClaims } from "@/features/auth";
import { useLiveRead } from "@/shared/network/live-read";
import { REALTIME_FALLBACK_POLL_MS, useRealtimeNudge } from "@/shared/network/use-realtime";
import { financeRefusal, referenceRefusal, type TransferToClear } from "../services/finance-reply";
import { clearTransfer, readTransfers } from "../services/finance-service";
import { TransfersView, type TransferNote } from "./TransfersView";

export function TransfersScreen({ testID }: { testID?: string }) {
  const { activeTenantId } = useClaims();
  const live = useLiveRead(activeTenantId ? `finance-transfers:${activeTenantId}` : null, readTransfers, REALTIME_FALLBACK_POLL_MS);
  const [refs, setRefs] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const [notes, setNotes] = useState<Record<string, TransferNote | undefined>>({});
  const refresh = live.refresh;
  useRealtimeNudge({ table: "trade_live_signals", tenantId: activeTenantId ?? null }, refresh);
  useFocusEffect(
    useCallback(() => {
      refresh();
    }, [refresh]),
  );

  const onClear = useCallback(
    async (t: TransferToClear) => {
      const ref = refs[t.order_id] ?? "";
      const why = referenceRefusal(ref);
      if (why) return setNotes((s) => ({ ...s, [t.order_id]: { tone: "danger", words: why } }));
      setBusy((s) => ({ ...s, [t.order_id]: true }));
      const r = await clearTransfer(t.order_id, ref);
      setBusy((s) => ({ ...s, [t.order_id]: false }));
      if (r.ok) {
        setRefs((s) => ({ ...s, [t.order_id]: "" }));
        setNotes((s) => ({ ...s, [t.order_id]: undefined }));
        refresh();
      } else {
        setNotes((s) => ({ ...s, [t.order_id]: { tone: "danger", words: financeRefusal(r.error) } }));
        refresh();
      }
    },
    [refs, refresh],
  );

  return (
    <TransfersView
      view={live.view}
      error={live.error}
      loading={live.loading}
      offline={live.offline}
      refs={refs}
      busy={busy}
      notes={notes}
      onRef={(id, s) => setRefs((x) => ({ ...x, [id]: s }))}
      onClear={(t) => void onClear(t)}
      onRefresh={live.refresh}
      testID={testID}
    />
  );
}
