// The live Today and Stock tabs of the STOCKIST (B8b): each a live,
// uncached read, read again when the tab regains focus and whenever one of the
// stockist's queued confirms, refusals or dispatches lands.
import { useFocusEffect } from "expo-router";
import { useCallback } from "react";
import { useClaims } from "@/features/auth";
import { useLiveRead } from "@/shared/network/live-read";
import { useTradeEntries, useTradeLanded } from "../hooks/use-trade-landed";
import { readStockistStock, readStockistToday } from "../services/stockist-service";
import { StockistStockView } from "./StockistStockView";
import { StockistTodayView } from "./StockistTodayView";

function useFocusRefresh(refresh: () => void) {
  useFocusEffect(
    useCallback(() => {
      refresh();
    }, [refresh]),
  );
  useTradeLanded(useTradeEntries(), refresh);
}

export function StockistTodayScreen({ onOpenOrders, onOpenStock, testID }: { onOpenOrders: () => void; onOpenStock: () => void; testID?: string }) {
  const { activeTenantId } = useClaims();
  const live = useLiveRead(activeTenantId ? `stockist-today:${activeTenantId}` : null, readStockistToday);
  useFocusRefresh(live.refresh);
  return (
    <StockistTodayView
      view={live.view}
      error={live.error}
      loading={live.loading}
      offline={live.offline}
      onOpenOrders={onOpenOrders}
      onOpenStock={onOpenStock}
      onRefresh={live.refresh}
      testID={testID}
    />
  );
}

export function StockistStockScreen({ testID }: { testID?: string }) {
  const { activeTenantId } = useClaims();
  const live = useLiveRead(activeTenantId ? `stockist-stock:${activeTenantId}` : null, readStockistStock);
  useFocusRefresh(live.refresh);
  return <StockistStockView view={live.view} error={live.error} loading={live.loading} offline={live.offline} onRefresh={live.refresh} testID={testID} />;
}
