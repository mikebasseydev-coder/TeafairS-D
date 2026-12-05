// The ZSA and ASA "Today" home (B4c, user 2026-12-04), presentational: it
// takes a live read (or a gallery sample shaped like one), the device's queue
// counts and Monvelo's holds tile, and draws Bento tiles that own their state.
// Counts only: no shop, owner, phone or buyer appears here (NDPA).
import type { ReactElement } from "react";
import { ScrollView, View } from "react-native";
import type { LiveRead } from "@/shared/network/live-read";
import { OFFLINE, tileState } from "@/shared/network/live-read";
import type { SemanticTone } from "@/shared/tokens";
import { Badge, BentoGrid, BentoTile, Button, ScreenHeader, TileCaption, TileFigure } from "@/shared/ui";
import { count, naira, readAgo } from "@/shared/format";
import { ROUTE_STATUS_WORDS, scopeWords, type TodayRoute, type TodayView } from "../services/today-reply";

export type TodayRead = Pick<LiveRead<TodayView>, "view" | "error" | "loading" | "offline" | "receivedAt" | "refresh">;

const ROUTE_TONE: Record<keyof typeof ROUTE_STATUS_WORDS, SemanticTone> = {
  PLANNED: "neutral",
  IN_PROGRESS: "success",
  COMPLETED: "success",
};



function RouteBody({ route }: { route: TodayRoute }) {
  if (!route.assigned) return <TileCaption>No route is planned for you today.</TileCaption>;
  return (
    <View style={{ gap: 8 }}>
      <View className="flex-row flex-wrap items-center" style={{ gap: 8 }}>
        <TileFigure value={`${count(route.visited)} of ${count(route.stops)}`} testID="route-progress" />
        <Badge tone={ROUTE_TONE[route.status]} label={ROUTE_STATUS_WORDS[route.status]} testID="route-status" />
      </View>
      <TileCaption>stops checked in, inside each stop&apos;s geofence</TileCaption>
    </View>
  );
}

/** "Waiting to send": the device's own queue, so it reads offline too. */
export function QueueTile({ pending, attention, onOpen }: { pending: number; attention: number; onOpen?: () => void }) {
  return (
    <BentoTile
      title="Waiting to send"
      span="1x1"
      state={{ status: "ready" }}
      accent={attention > 0 ? "danger" : pending > 0 ? "warning" : undefined}
      testID="tile-queue"
    >
      <TileFigure value={count(pending)} testID="queue-pending" />
      {attention > 0 ? (
        <Badge tone="danger" label={`${count(attention)} need${attention === 1 ? "s" : ""} attention`} testID="queue-attention" />
      ) : (
        <TileCaption>{pending > 0 ? "saved on this phone, sent when online" : "everything is sent"}</TileCaption>
      )}
      {onOpen && pending + attention > 0 ? <Button label="See what's waiting" arrow onPress={onOpen} testID="queue-open" /> : null}
    </BentoTile>
  );
}

export type FieldTodayViewProps = {
  read: TodayRead;
  now: number;
  /** Monvelo's holds tile, composed by the route (src/app), placed in this grid. */
  holds: ReactElement;
  queue: { pending: number; attention: number };
  /** Opens Needs attention (B5); the route pushes /queue. */
  onOpenQueue?: () => void;
  testID?: string;
};

export function FieldTodayView({ read, now, holds, queue, onOpenQueue, testID = "field-today" }: FieldTodayViewProps) {
  const v = read.view;
  const s = <V,>(x: V | null | undefined) => tileState(read, x);
  const line = read.offline ? OFFLINE : read.receivedAt ? readAgo(read.receivedAt, now) : read.loading ? "Loading…" : "";
  const route = v?.route;
  return (
    <ScrollView testID={testID} className="flex-1 bg-canvas" contentContainerStyle={{ padding: 16, paddingBottom: 32 }}>
      <View style={{ width: "100%", maxWidth: 960, alignSelf: "center", gap: 16 }}>
        <ScreenHeader
          title="Today"
          subtitle={scopeWords(v?.scope ?? null)}
          subtitleTestID="today-scope"
          pills={[
            read.offline
              ? { tone: "warning", label: "Offline", testID: "today-live-badge" }
              : { tone: "success", label: "Live, not cached", testID: "today-live-badge" },
          ]}
        >
          <TileCaption testID="today-read">{line}</TileCaption>
        </ScreenHeader>
        <BentoGrid testID="today-bento">
          <BentoTile
            title="Today's route"
            span="2x1"
            // no route today is an answer, not a failure
            state={route && !route.assigned && !read.offline ? { status: "ready" } : s(route)}
            onRetry={read.refresh}
            accent={route?.assigned && route.status !== "PLANNED" ? ROUTE_TONE[route.status] : undefined}
            testID="tile-route"
          >
            {route ? <RouteBody route={route} /> : null}
          </BentoTile>
          <BentoTile title="Orders today" span="1x1" state={s(v?.orders_today)} onRetry={read.refresh} testID="tile-orders-today">
            {v?.orders_today ? (
              <>
                <TileFigure value={count(v.orders_today.count)} />
                <TileCaption>{naira(v.orders_today.total)} booked</TileCaption>
              </>
            ) : null}
          </BentoTile>
          <BentoTile title="Shops covered" span="1x1" state={s(v?.shops_covered)} onRetry={read.refresh} testID="tile-shops-covered">
            {v?.shops_covered ? (
              <>
                <TileFigure value={count(v.shops_covered.count)} />
                <TileCaption>in your {v.shops_covered.in}</TileCaption>
              </>
            ) : null}
          </BentoTile>
          {holds}
          <QueueTile pending={queue.pending} attention={queue.attention} onOpen={onOpenQueue} />
        </BentoGrid>
      </View>
    </ScrollView>
  );
}
