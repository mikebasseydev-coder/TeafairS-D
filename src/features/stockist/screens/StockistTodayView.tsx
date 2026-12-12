// The STOCKIST's Today (B8b): the depot's day in figures (orders to
// confirm, to dispatch, on the road, delivered and refused today) and its
// stock warnings, with a way into Orders and Stock. Pure. Counts and naira
// totals only: no shop, phone or code. At 360 dp the figures sit three
// across (StatStrip) and wrap their words, never their figures.
import { ScrollView, View } from "react-native";
import type { AppError } from "@/shared/network/errors";
import { count, naira } from "@/shared/format";
import { Banner, Button, Card, EmptyState, SkeletonList, StatCell, StatStrip, Text, TileCaption } from "@/shared/ui";
import { stockistRefusal, type StockistToday } from "../services/stockist-reply";

export type StockistTodayViewProps = {
  view: StockistToday | null;
  error: AppError | null;
  loading: boolean;
  offline: boolean;
  onOpenOrders: () => void;
  onOpenStock: () => void;
  onRefresh: () => void;
  testID?: string;
};

export function StockistTodayView(p: StockistTodayViewProps) {
  const v = p.view;
  const unavailable = p.offline ? "Unavailable offline" : undefined;
  const fig = (n: number | undefined) => (n === undefined ? null : count(n));
  return (
    <ScrollView className="flex-1 bg-canvas" contentContainerStyle={{ padding: 16, paddingBottom: 24, gap: 16 }} testID={p.testID ?? "stockist-today"}>
      <View style={{ gap: 4 }}>
        <Text variant="title">Today</Text>
        {v && v.depots.length > 0 ? <TileCaption testID="stockist-depot-name">{v.depots.map((d) => d.name).join(", ")}</TileCaption> : null}
      </View>
      {p.offline ? <Banner tone="warning" title="Unavailable offline" message="Your depot's figures return when this phone is back online." testID="stockist-today-offline" /> : null}
      {p.error && !p.offline ? (
        <Banner tone="danger" title={stockistRefusal(p.error)} action={{ label: "Try again", onPress: p.onRefresh }} testID="stockist-today-error" />
      ) : null}
      {p.loading && !v ? <SkeletonList rows={2} testID="stockist-today-loading" /> : null}
      {v && v.depots.length === 0 ? (
        <EmptyState title="No depot yet" message="Your day appears here once a client service manager names you as a depot's stockist." testID="stockist-today-no-depot" />
      ) : null}
      {v && v.depots.length > 0 ? (
        <>
          <StatStrip testID="stockist-today-orders">
            <StatCell label="To confirm" value={fig(v.to_confirm)} unavailable={unavailable} testID="stockist-stat-confirm" />
            <StatCell label="To dispatch" value={fig(v.to_dispatch)} unavailable={unavailable} testID="stockist-stat-dispatch" />
            <StatCell label="In transit" value={fig(v.in_transit)} note={naira(v.in_transit_value)} unavailable={unavailable} testID="stockist-stat-transit" />
          </StatStrip>
          <StatStrip testID="stockist-today-closed">
            <StatCell label="Delivered today" value={fig(v.delivered_today)} note={naira(v.delivered_today_value)} unavailable={unavailable} testID="stockist-stat-delivered" />
            <StatCell label="Refused today" value={fig(v.refused_today)} unavailable={unavailable} testID="stockist-stat-refused" />
            <StatCell label="Low or out" value={fig(v.stock.low + v.stock.out)} note={`of ${count(v.stock.products)} products`} unavailable={unavailable} testID="stockist-stat-stock" />
          </StatStrip>
          {v.stock.out > 0 ? (
            <Banner tone="danger" title={`${count(v.stock.out)} product${v.stock.out === 1 ? " is" : "s are"} out of stock`} testID="stockist-today-out" />
          ) : null}
          <Card>
            <View style={{ gap: 8 }}>
              <Button label="Open orders" icon="truck" arrow onPress={p.onOpenOrders} testID="stockist-open-orders" />
              <Button label="Check stock" icon="box" variant="secondary" onPress={p.onOpenStock} testID="stockist-open-stock" />
            </View>
          </Card>
        </>
      ) : null}
    </ScrollView>
  );
}
