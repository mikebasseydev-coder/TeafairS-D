// The DSA's (and DSM's) team orders (B9): each premise retailer's order with
// its mode, stage and the caller's commission. Read only.
import { View } from "react-native";
import { lagosTime, naira } from "@/shared/format";
import { Badge, Banner, Card, EmptyState, KeyboardAwareScroll, SkeletonList, Text, TileCaption } from "@/shared/ui";
import { useDsaWorkspace } from "../hooks/use-dsa-workspace";
import { MODE_LABELS, dsaRefusal, stageLabel, type TeamOrder } from "../services/dsa-reply";

function TeamOrderCard({ o }: { o: TeamOrder }) {
  const done = o.stage === "COMPLETED";
  return (
    <Card testID={`dsa-order-${o.reference}`}>
      <View style={{ gap: 6 }}>
        <View className="flex-row flex-wrap items-center justify-between" style={{ gap: 8 }}>
          <Text variant="heading" tabular style={{ letterSpacing: 0.5 }}>
            {o.reference}
          </Text>
          <Text variant="heading" tabular>
            {naira(o.total_amount)}
          </Text>
        </View>
        <Text variant="body">{o.premise_name ?? "A premise retailer"}</Text>
        <View className="flex-row flex-wrap items-center" style={{ gap: 8 }}>
          <Badge tone={done ? "success" : o.stage === "CANCELLED" ? "neutral" : "info"} label={stageLabel(o.stage)} testID={`dsa-order-stage-${o.reference}`} />
          <Badge tone="neutral" label={MODE_LABELS[o.fulfilment_mode]} />
        </View>
        <TileCaption>
          {o.location ? `${o.location} · ` : ""}
          {lagosTime(o.placed_at)}
        </TileCaption>
        {o.my_commission && Number(o.my_commission) > 0 ? (
          <TileCaption>
            {o.attribution_status === "EARNED" ? "You earned" : o.attribution_status === "VOID" ? "Not earned" : "You earn"} {naira(o.my_commission)}
          </TileCaption>
        ) : null}
      </View>
    </Card>
  );
}

export function DsaOrdersScreen({ testID }: { testID?: string }) {
  const live = useDsaWorkspace();
  const orders = live.view?.orders ?? [];
  return (
    <View className="flex-1 bg-canvas">
      <KeyboardAwareScroll contentContainerStyle={{ padding: 16, gap: 12 }} paddingBottom={24} testID={testID ?? "dsa-orders"}>
        <Text variant="title">Retailer orders</Text>
        {live.error && !live.offline ? (
          <Banner tone="danger" title={dsaRefusal(live.error)} action={{ label: "Try again", onPress: live.refresh }} testID="dsa-orders-error" />
        ) : null}
        {live.loading && !live.view ? <SkeletonList rows={3} /> : null}
        {live.view && orders.length === 0 ? (
          <EmptyState title="No orders yet" message="Orders your premise retailers book appear here." testID="dsa-orders-empty" />
        ) : null}
        {orders.map((o) => (
          <TeamOrderCard key={o.order_id} o={o} />
        ))}
      </KeyboardAwareScroll>
    </View>
  );
}
