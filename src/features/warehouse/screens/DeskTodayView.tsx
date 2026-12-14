// A fulfilment desk's Today (B8b, B8c): the day in figures and the stock
// warnings, with a way into Orders and Stock. Pure. Counts and naira totals
// only: no shop, phone or code. At 360 dp the figures sit three across
// (StatStrip) and wrap their words, never their figures. The depot (STOCKIST)
// shows refused orders; the warehouse (LM) shows what waits for Finance and
// what left today instead, since a paid order is never refused there.
import { ScrollView, View } from "react-native";
import type { AppError } from "@/shared/network/errors";
import { count, naira } from "@/shared/format";
import { Banner, Button, Card, EmptyState, SkeletonList, StatCell, StatStrip, Text, TileCaption } from "@/shared/ui";
import { deskRefusal, type Desk, type DeskToday } from "../services/desk-reply";

export type DeskTodayViewProps = {
  desk: Desk;
  view: DeskToday | null;
  error: AppError | null;
  loading: boolean;
  offline: boolean;
  onOpenOrders: () => void;
  onOpenStock: () => void;
  /** The warehouse only: the web orders' Deliveries screen. */
  onOpenDeliveries?: () => void;
  onRefresh: () => void;
  testID?: string;
};

export function DeskTodayView(p: DeskTodayViewProps) {
  const v = p.view;
  const id = p.desk === "depot" ? "stockist" : "warehouse";
  const unavailable = p.offline ? "Unavailable offline" : undefined;
  const fig = (n: number | undefined) => (n === undefined ? null : count(n));
  const has = v && v.sites.length > 0;
  return (
    <ScrollView className="flex-1 bg-canvas" contentContainerStyle={{ padding: 16, paddingBottom: 24, gap: 16 }} testID={p.testID ?? `${id}-today`}>
      <View style={{ gap: 4 }}>
        <Text variant="title">Today</Text>
        {has ? <TileCaption testID={`${id}-site-name`}>{v.sites.map((d) => d.name).join(", ")}</TileCaption> : null}
      </View>
      {p.offline ? (
        <Banner tone="warning" title="Unavailable offline" message="Today's figures return when this phone is back online." testID={`${id}-today-offline`} />
      ) : null}
      {p.error && !p.offline ? (
        <Banner tone="danger" title={deskRefusal(p.error)} action={{ label: "Try again", onPress: p.onRefresh }} testID={`${id}-today-error`} />
      ) : null}
      {p.loading && !v ? <SkeletonList rows={2} testID={`${id}-today-loading`} /> : null}
      {v && v.sites.length === 0 ? (
        p.desk === "depot" ? (
          <EmptyState title="No depot yet" message="Your day appears here once a client service manager names you as a depot's stockist." testID="stockist-today-no-depot" />
        ) : (
          <EmptyState title="No warehouse yet" message="Your day appears here once your brand has a central or regional warehouse." testID="warehouse-today-no-site" />
        )
      ) : null}
      {has && p.desk === "depot" ? (
        <>
          <StatStrip testID="stockist-today-orders">
            <StatCell label="To confirm" value={fig(v.to_confirm)} unavailable={unavailable} testID="stockist-stat-confirm" />
            <StatCell label="To dispatch" value={fig(v.to_dispatch)} unavailable={unavailable} testID="stockist-stat-dispatch" />
            <StatCell label="In transit" value={fig(v.in_transit)} note={naira(v.in_transit_value)} unavailable={unavailable} testID="stockist-stat-transit" />
          </StatStrip>
          <StatStrip testID="stockist-today-closed">
            <StatCell
              label="Delivered today"
              value={fig(v.delivered_today)}
              note={v.delivered_today_value ? naira(v.delivered_today_value) : undefined}
              unavailable={unavailable}
              testID="stockist-stat-delivered"
            />
            <StatCell label="Awaiting approval" value={fig(v.awaiting_finance)} note={v.fees_today ? `${naira(v.fees_today)} fees today` : undefined} unavailable={unavailable} testID="stockist-stat-awaiting" />
            <StatCell label="Low or out" value={fig(v.stock.low + v.stock.out)} note={`of ${count(v.stock.products)} products`} unavailable={unavailable} testID="stockist-stat-stock" />
          </StatStrip>
        </>
      ) : null}
      {has && p.desk === "warehouse" ? (
        <>
          <StatStrip testID="warehouse-today-orders">
            <StatCell label="Awaiting Finance" value={fig(v.awaiting_finance)} unavailable={unavailable} testID="warehouse-stat-finance" />
            <StatCell label="Ready to confirm" value={fig(v.to_confirm)} unavailable={unavailable} testID="warehouse-stat-confirm" />
            <StatCell label="To dispatch" value={fig(v.to_dispatch)} unavailable={unavailable} testID="warehouse-stat-dispatch" />
          </StatStrip>
          <StatStrip testID="warehouse-today-road">
            <StatCell label="In transit" value={fig(v.in_transit)} note={naira(v.in_transit_value)} unavailable={unavailable} testID="warehouse-stat-transit" />
            <StatCell label="Dispatched today" value={fig(v.dispatched_today)} note={`${count(v.delivered_today)} delivered`} unavailable={unavailable} testID="warehouse-stat-dispatched" />
            <StatCell label="Low or out" value={fig(v.stock.low + v.stock.out)} note={`of ${count(v.stock.products)} products`} unavailable={unavailable} testID="warehouse-stat-stock" />
          </StatStrip>
          {v.awaiting_finance > 0 ? (
            <Banner
              tone="info"
              title={`${count(v.awaiting_finance)} bank transfer${v.awaiting_finance === 1 ? "" : "s"} awaiting Finance`}
              message="They unlock here once Finance clears the transfer. Nothing to do until then."
              testID="warehouse-today-finance"
            />
          ) : null}
          {v.open_monvelo > 0 ? <TileCaption testID="warehouse-today-monvelo">{`${count(v.open_monvelo)} Monvelo order${v.open_monvelo === 1 ? "" : "s"} open (dispatched through Monvelo)`}</TileCaption> : null}
        </>
      ) : null}
      {has && v.stock.out > 0 ? (
        <Banner tone="danger" title={`${count(v.stock.out)} product${v.stock.out === 1 ? " is" : "s are"} out of stock`} testID={`${id}-today-out`} />
      ) : null}
      {has ? (
        <Card>
          <View style={{ gap: 8 }}>
            <Button label="Open orders" icon="truck" arrow onPress={p.onOpenOrders} testID={`${id}-open-orders`} />
            <Button label="Check stock" icon="box" variant="secondary" onPress={p.onOpenStock} testID={`${id}-open-stock`} />
            {p.onOpenDeliveries ? (
              <Button label="Web deliveries" variant="secondary" onPress={p.onOpenDeliveries} testID="warehouse-open-deliveries" />
            ) : null}
          </View>
        </Card>
      ) : null}
    </ScrollView>
  );
}
