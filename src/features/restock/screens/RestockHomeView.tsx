// The shop owner's restock home (B4d, user 2026-12-04), presentational: it
// takes the live active-orders read, the cached restock read (or gallery
// samples shaped like them) and Monvelo's delivery-code tile, and draws Bento
// tiles that own their state. The owner's own orders only; no buyer, shop
// contact or code appears here (NDPA). The list is read-only: reorders go
// through the shop's field agent (ruling 2026-12-04).
import type { ReactElement, ReactNode } from "react";
import { ScrollView, View } from "react-native";
import type { LiveRead } from "@/shared/network/live-read";
import { OFFLINE, tileState } from "@/shared/network/live-read";
import type { SemanticTone } from "@/shared/tokens";
import { Badge, BentoGrid, BentoTile, Text } from "@/shared/ui";
import { count, day, naira, qty, readAgo, updatedAgo } from "../format";
import { STAGE_WORDS, type ActiveView, type RestockView, type Stage } from "../services/restock-reply";

type ReadOf<V> = Pick<LiveRead<V>, "view" | "error" | "loading" | "offline" | "receivedAt" | "refresh">;
export type ActiveRead = ReadOf<ActiveView>;
export type RestockRead = ReadOf<RestockView>;

const STAGE_TONE: Record<Stage, SemanticTone> = { PENDING: "neutral", PAID: "info", IN_TRANSIT: "brand" };

const Caption = ({ children, testID }: { children: ReactNode; testID?: string }) => (
  <Text variant="caption" color="muted" testID={testID}>
    {children}
  </Text>
);

/** One line of a tile's list: words on the left (they wrap), a figure kept whole on the right. */
function Row({ left, right, sub, testID }: { left: ReactNode; right?: ReactNode; sub?: string; testID?: string }) {
  return (
    <View style={{ gap: 2 }} testID={testID}>
      {/* a rule of its own: a border-t class draws a full box on Android */}
      <View className="bg-hairline" style={{ height: 1, marginBottom: 6 }} />
      <View className="flex-row items-start" style={{ gap: 8 }}>
        <View className="flex-1" style={{ minWidth: 0 }}>
          {typeof left === "string" ? <Text variant="label">{left}</Text> : left}
        </View>
        {right != null ? <View style={{ flexShrink: 0 }}>{right}</View> : null}
      </View>
      {sub ? <Caption>{sub}</Caption> : null}
    </View>
  );
}

const lines = (n: number) => `${count(n)} line${n === 1 ? "" : "s"}`;

export type RestockHomeViewProps = {
  active: ActiveRead;
  restock: RestockRead;
  now: number;
  /** Monvelo's delivery-code tile, composed by the route (src/app), placed in this grid. */
  codes: ReactElement;
  testID?: string;
};

export function RestockHomeView({ active, restock, now, codes, testID = "restock-home" }: RestockHomeViewProps) {
  const a = active.view;
  const r = restock.view;
  const shops = a?.shops ?? r?.shops ?? null;
  const live = active.offline ? OFFLINE : active.receivedAt ? readAgo(active.receivedAt, now) : active.loading ? "Loading…" : "";
  const generated = r?.generated_at ? Date.parse(r.generated_at) : NaN;
  const updated = restock.offline ? OFFLINE : Number.isFinite(generated) ? updatedAgo(generated, now) : "";
  const cached = <V,>(x: V | null | undefined) => tileState(restock, x);
  const orders = a?.active;
  return (
    <ScrollView testID={testID} className="flex-1 bg-canvas" contentContainerStyle={{ padding: 16, paddingBottom: 32 }}>
      <View style={{ width: "100%", maxWidth: 960, alignSelf: "center", gap: 16 }}>
        <View style={{ gap: 8 }}>
          <View style={{ gap: 2 }}>
            <Text variant="heading" accessibilityRole="header">
              Restock
            </Text>
            <Caption testID="restock-shops">
              {shops == null ? "Your shops" : shops === 0 ? "No shop is registered to you" : `Your ${count(shops)} shop${shops === 1 ? "" : "s"}`}
            </Caption>
          </View>
          <View className="flex-row flex-wrap items-center justify-between" style={{ gap: 8 }}>
            <Text variant="caption" color="muted" testID="restock-read">
              {live}
            </Text>
            <Badge tone="brand" label="Live, not cached" testID="restock-live-badge" />
          </View>
        </View>
        <BentoGrid testID="restock-bento">
          <BentoTile title="On its way" span="2x1" state={tileState(active, orders)} onRetry={active.refresh} testID="tile-active-orders">
            {orders ? (
              <View style={{ gap: 8 }}>
                <Text variant="display" tabular testID="active-count">
                  {count(orders.count)}
                </Text>
                {orders.count === 0 ? <Caption>Nothing on its way. Your field agent places your next order.</Caption> : null}
                {orders.orders.map((o) => (
                  <Row
                    key={o.ref}
                    testID={`active-${o.ref}`}
                    left={<Text variant="label">Order {o.ref}</Text>}
                    right={<Badge tone={STAGE_TONE[o.stage]} label={STAGE_WORDS[o.stage]} />}
                    sub={`${naira(o.total)} · ${lines(o.items)} · placed ${day(o.placed_at)}`}
                  />
                ))}
                {orders.count > orders.orders.length ? <Caption>and {count(orders.count - orders.orders.length)} more</Caption> : null}
              </View>
            ) : null}
          </BentoTile>
          {codes}
          <BentoTile title="Buy again" span="2x1" state={cached(r?.buy_again)} onRetry={restock.refresh} testID="tile-buy-again">
            {r?.buy_again ? (
              <View style={{ gap: 8 }}>
                {r.buy_again.length === 0 ? <Caption>Nothing ordered yet.</Caption> : null}
                {r.buy_again.map((b) => (
                  <Row
                    key={b.sku}
                    testID={`again-${b.sku}`}
                    left={b.name}
                    right={
                      <Text variant="label" tabular>
                        {naira(b.price)}
                      </Text>
                    }
                    sub={`last time ${qty(b.last_qty)} on ${day(b.last_ordered_on)} · price a unit today`}
                  />
                ))}
                <Caption>Ask your field agent to reorder.</Caption>
                <Caption testID="restock-updated">{updated}</Caption>
              </View>
            ) : null}
          </BentoTile>
          <BentoTile title="Recent invoices" span="2x1" state={cached(r?.invoices)} onRetry={restock.refresh} testID="tile-invoices">
            {r?.invoices ? (
              <View style={{ gap: 8 }}>
                {r.invoices.length === 0 ? <Caption>No delivered order yet.</Caption> : null}
                {r.invoices.map((i) => (
                  <Row
                    key={i.ref}
                    testID={`invoice-${i.ref}`}
                    left={<Text variant="label">Order {i.ref}</Text>}
                    right={
                      <Text variant="label" tabular>
                        {naira(i.total)}
                      </Text>
                    }
                    sub={`delivered ${day(i.delivered_on)} · ${lines(i.items)} · ${i.paid ? "paid" : "not paid yet"}`}
                  />
                ))}
              </View>
            ) : null}
          </BentoTile>
        </BentoGrid>
      </View>
    </ScrollView>
  );
}
