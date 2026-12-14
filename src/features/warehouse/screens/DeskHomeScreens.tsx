// The live Today and Stock tabs of a fulfilment desk (B8b, B8c): each a live,
// uncached read, read again when the tab regains focus and whenever one of the
// desk's queued confirms, refusals or dispatches lands.
import { useFocusEffect } from "expo-router";
import { useCallback } from "react";
import { useClaims } from "@/features/auth";
import { useLiveRead } from "@/shared/network/live-read";
import { useRealtimeNudge } from "@/shared/network/use-realtime";
import { useTradeEntries, useTradeLanded } from "../hooks/use-trade-landed";
import type { Desk } from "../services/desk-reply";
import { readDeskStock, readDeskToday } from "../services/desk-service";
import { DeskStockView } from "./DeskStockView";
import { DeskTodayView } from "./DeskTodayView";

function useFocusRefresh(refresh: () => void) {
  // B8d: a release, a clearance or a stock movement in this tenant reads the desk again
  const { activeTenantId } = useClaims();
  useRealtimeNudge({ table: "trade_live_signals", tenantId: activeTenantId ?? null }, refresh);
  useFocusEffect(
    useCallback(() => {
      refresh();
    }, [refresh]),
  );
  useTradeLanded(useTradeEntries(), refresh);
}

export function DeskTodayScreen({
  desk,
  onOpenOrders,
  onOpenStock,
  onOpenDeliveries,
  testID,
}: {
  desk: Desk;
  onOpenOrders: () => void;
  onOpenStock: () => void;
  onOpenDeliveries?: () => void;
  testID?: string;
}) {
  const { activeTenantId } = useClaims();
  const read = useCallback(() => readDeskToday(desk), [desk]);
  const live = useLiveRead(activeTenantId ? `${desk}-today:${activeTenantId}` : null, read);
  useFocusRefresh(live.refresh);
  return (
    <DeskTodayView
      desk={desk}
      view={live.view}
      error={live.error}
      loading={live.loading}
      offline={live.offline}
      onOpenOrders={onOpenOrders}
      onOpenStock={onOpenStock}
      onOpenDeliveries={onOpenDeliveries}
      onRefresh={live.refresh}
      testID={testID}
    />
  );
}

export function DeskStockScreen({ desk, testID }: { desk: Desk; testID?: string }) {
  const { activeTenantId } = useClaims();
  const read = useCallback(() => readDeskStock(desk), [desk]);
  const live = useLiveRead(activeTenantId ? `${desk}-stock:${activeTenantId}` : null, read);
  useFocusRefresh(live.refresh);
  return <DeskStockView desk={desk} view={live.view} error={live.error} loading={live.loading} offline={live.offline} onRefresh={live.refresh} testID={testID} />;
}
