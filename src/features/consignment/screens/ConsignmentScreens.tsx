// The live consignment screens (B8d): the stockist depots' stock and the
// releases (LM, TENANT_ADMIN), and the daily close-of-business reconciliation
// (LM, FINANCE_OFFICER, TENANT_ADMIN). Each is a live, uncached read, read
// again on focus and on every realtime nudge (trade_live_signals: an order, a
// clearance, a release, a dispatch, a stock movement or a reconciliation in
// this tenant); it polls only as a fallback. The writes are online only, a
// fresh key per try, and the read follows each one.
import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { View } from "react-native";
import { useClaims } from "@/features/auth";
import { useLiveRead } from "@/shared/network/live-read";
import { REALTIME_FALLBACK_POLL_MS, useRealtimeNudge } from "@/shared/network/use-realtime";
import { ChoiceButtons } from "@/shared/ui";
import { addDays, consignmentRefusal, lagosDate, type CobReconciliation, type ReleaseOrder } from "../services/consignment-reply";
import { readCob, readInventory, releaseStock, runCob, signOffCob } from "../services/consignment-service";
import { CobView, type CobDay, type CobNote } from "./CobView";
import { StockistInventoryView, type ReleaseNote } from "./StockistInventoryView";

function useLive<T>(key: string | null, load: () => Promise<import("@/shared/network/errors").Result<T>>) {
  const { activeTenantId } = useClaims();
  const live = useLiveRead(activeTenantId && key ? `${key}:${activeTenantId}` : null, load, REALTIME_FALLBACK_POLL_MS);
  const refresh = live.refresh;
  useRealtimeNudge({ table: "trade_live_signals", tenantId: activeTenantId ?? null }, refresh);
  useFocusEffect(
    useCallback(() => {
      refresh();
    }, [refresh]),
  );
  return live;
}

export function StockistInventoryScreen({ testID }: { testID?: string }) {
  const live = useLive("stockist-inventory", readInventory);
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const [notes, setNotes] = useState<Record<string, ReleaseNote | undefined>>({});
  const refresh = live.refresh;
  const onRelease = useCallback(
    async (o: ReleaseOrder) => {
      setBusy((s) => ({ ...s, [o.order_id]: true }));
      const r = await releaseStock(o.order_id);
      setBusy((s) => ({ ...s, [o.order_id]: false }));
      setNotes((s) => ({ ...s, [o.order_id]: r.ok ? { tone: "success", words: `${o.reference} released to ${o.depot}.` } : { tone: "danger", words: consignmentRefusal(r.error) } }));
      refresh();
    },
    [refresh],
  );
  return (
    <StockistInventoryView
      view={live.view}
      error={live.error}
      loading={live.loading}
      offline={live.offline}
      busy={busy}
      notes={notes}
      onRelease={(o) => void onRelease(o)}
      onRefresh={refresh}
      testID={testID}
    />
  );
}

export function CobScreen({ testID }: { testID?: string }) {
  const [day, setDay] = useState<CobDay>("yesterday");
  const date = useCallback(() => {
    const today = lagosDate(new Date());
    return day === "today" ? today : addDays(today, -1);
  }, [day]);
  const load = useCallback(() => readCob(date()), [date]);
  const live = useLive(`stockist-cob:${day}`, load);
  const refresh = live.refresh;
  const [running, setRunning] = useState(false);
  const [runNote, setRunNote] = useState<CobNote | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const [signNotes, setSignNotes] = useState<Record<string, CobNote | undefined>>({});

  const onRun = useCallback(async () => {
    setRunning(true);
    // the day chosen on the strip, never the shown read's (it may still be the other day's)
    const r = await runCob(date());
    setRunning(false);
    setRunNote(r.ok ? { tone: "success", words: "Reconciled. Each depot's figures are below." } : { tone: "danger", words: consignmentRefusal(r.error) });
    refresh();
  }, [date, refresh]);

  const onSignOff = useCallback(
    async (rec: CobReconciliation) => {
      setBusy((s) => ({ ...s, [rec.reconciliation_id]: true }));
      const r = await signOffCob(rec.reconciliation_id, notes[rec.reconciliation_id] ?? "");
      setBusy((s) => ({ ...s, [rec.reconciliation_id]: false }));
      setSignNotes((s) => ({ ...s, [rec.reconciliation_id]: r.ok ? { tone: "success", words: "Signed off." } : { tone: "danger", words: consignmentRefusal(r.error) } }));
      refresh();
    },
    [notes, refresh],
  );

  return (
    <CobView
      view={live.view}
      error={live.error}
      loading={live.loading}
      offline={live.offline}
      day={day}
      onDay={(d) => {
        setRunNote(null);
        setDay(d);
      }}
      running={running}
      runNote={runNote}
      onRun={() => void onRun()}
      notes={notes}
      busy={busy}
      signNotes={signNotes}
      onNote={(id, s) => setNotes((x) => ({ ...x, [id]: s }))}
      onSignOff={(r) => void onSignOff(r)}
      onRefresh={refresh}
      testID={testID}
    />
  );
}

export type ConsignmentSection = "depots" | "cob";

const SECTIONS = [
  { key: "depots", label: "Stockists" },
  { key: "cob", label: "COB" },
] as const;

/** The TENANT_ADMIN's Stockists tab: the depots and the reconciliation, read-only. */
export function ConsignmentScreen({ testID }: { testID?: string }) {
  const [section, setSection] = useState<ConsignmentSection>("depots");
  return (
    <View className="flex-1 bg-canvas" testID={testID}>
      <View style={{ paddingHorizontal: 16, paddingTop: 12 }}>
        <ChoiceButtons options={SECTIONS} value={section} onChange={setSection} label="Section" testIDPrefix="consignment-section" direction="strip" />
      </View>
      <View className="flex-1">{section === "depots" ? <StockistInventoryScreen /> : <CobScreen />}</View>
    </View>
  );
}
