// The premise retailer's Orders (B9): each order with its mode, where it is
// collected or sent from, its stage, and the commission it earns once the
// code is verified. An order Finance has not cleared can be cancelled
// (online only). Live, read again on focus.
import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { View } from "react-native";
import { useClaims } from "@/features/auth";
import { lagosTime, naira } from "@/shared/format";
import { useLiveRead } from "@/shared/network/live-read";
import { REALTIME_FALLBACK_POLL_MS } from "@/shared/network/use-realtime";
import { Badge, Banner, Button, Card, EmptyState, KeyboardAwareScroll, SkeletonList, Text, TileCaption } from "@/shared/ui";
import { usePremiseLanded } from "../hooks/use-premise-landed";
import { MODE_WORDS, STAGE_WORDS, resellerRefusal, type ResellerOrder } from "../services/reseller-reply";
import { cancelPremiseOrder, readResellerOrders } from "../services/reseller-service";

function stageHint(o: ResellerOrder): string | null {
  if (o.stage === "AWAITING_FINANCE") return `Pay Teafair by bank transfer quoting ${o.reference}. It moves once Finance confirms.`;
  if (o.stage === "READY_FOR_PICKUP") return "Your 6-digit code is in your email: read it out when you collect.";
  if (o.stage === "IN_TRANSIT") return "On the way. Read the code from your email to the driver.";
  return null;
}

function ResellerOrderCard({ o, busy, note, offline, onCancel }: { o: ResellerOrder; busy: boolean; note?: string; offline: boolean; onCancel: () => void }) {
  const stage = STAGE_WORDS[o.stage];
  const hint = stageHint(o);
  return (
    <Card testID={`reseller-order-${o.reference}`}>
      <View style={{ gap: 6 }}>
        <View className="flex-row flex-wrap items-center justify-between" style={{ gap: 8 }}>
          <Text variant="heading" tabular style={{ letterSpacing: 0.5 }}>
            {o.reference}
          </Text>
          <Text variant="heading" tabular>
            {naira(o.total_amount)}
          </Text>
        </View>
        <View className="flex-row flex-wrap items-center" style={{ gap: 8 }}>
          <Badge tone={stage.tone} label={stage.words} testID={`reseller-stage-${o.reference}`} />
          <Badge tone="neutral" label={MODE_WORDS[o.fulfilment_mode].label} />
        </View>
        {o.location ? (
          <TileCaption>
            {o.fulfilment_mode === "DIRECT_DISPATCH" ? "From" : "At"} {o.location}
            {o.location_address ? ` · ${o.location_address}` : ""}
          </TileCaption>
        ) : null}
        {o.lines.map((l) => (
          <TileCaption key={l.sku_code}>
            {l.qty} × {l.product_name ?? l.sku_code}
            {l.size_label ? ` ${l.size_label}` : ""}
          </TileCaption>
        ))}
        <TileCaption>Placed {lagosTime(o.placed_at)}</TileCaption>
        {o.retailer_commission && Number(o.retailer_commission) > 0 ? (
          <TileCaption testID={`reseller-commission-${o.reference}`}>
            {o.attribution_status === "EARNED" ? "Earned" : o.attribution_status === "VOID" ? "Not earned" : "Earns"} {naira(o.retailer_commission)}
          </TileCaption>
        ) : null}
        {hint ? <TileCaption testID={`reseller-hint-${o.reference}`}>{hint}</TileCaption> : null}
        {o.can_cancel ? (
          <Button label="Cancel order" variant="secondary" onPress={onCancel} busy={busy} disabled={offline || busy} testID={`reseller-cancel-${o.reference}`} />
        ) : null}
        {note ? <Banner tone="danger" title={note} /> : null}
      </View>
    </Card>
  );
}

export function ResellerOrdersScreen({ testID }: { testID?: string }) {
  const { activeTenantId } = useClaims();
  const live = useLiveRead(activeTenantId ? `reseller-orders:${activeTenantId}` : null, readResellerOrders, REALTIME_FALLBACK_POLL_MS);
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const [notes, setNotes] = useState<Record<string, string | undefined>>({});
  const refresh = live.refresh;
  const waiting = usePremiseLanded(refresh);
  useFocusEffect(
    useCallback(() => {
      refresh();
    }, [refresh]),
  );
  const onCancel = async (o: ResellerOrder) => {
    setBusy((s) => ({ ...s, [o.order_id]: true }));
    const r = await cancelPremiseOrder(o.order_id);
    setBusy((s) => ({ ...s, [o.order_id]: false }));
    setNotes((s) => ({ ...s, [o.order_id]: r.ok ? undefined : resellerRefusal(r.error) }));
    refresh();
  };
  const orders = live.view ?? [];
  return (
    <View className="flex-1 bg-canvas">
      <KeyboardAwareScroll contentContainerStyle={{ padding: 16, gap: 12 }} paddingBottom={24} testID={testID ?? "reseller-orders"}>
        <Text variant="title">Orders</Text>
        {waiting > 0 ? (
          <Banner
            tone="info"
            title={waiting === 1 ? "1 order waiting to be sent" : `${waiting} orders waiting to be sent`}
            message="It is placed as soon as this phone is online."
            testID="reseller-orders-waiting"
          />
        ) : null}
        {live.error && !live.offline ? (
          <Banner tone="danger" title={resellerRefusal(live.error)} action={{ label: "Try again", onPress: refresh }} testID="reseller-orders-error" />
        ) : null}
        {live.offline && !live.view ? <Banner tone="warning" title="Offline" message="Your orders appear when this phone is back online." /> : null}
        {live.loading && !live.view ? <SkeletonList rows={3} /> : null}
        {live.view && orders.length === 0 ? (
          <EmptyState title="No orders yet" message="Book an order and it appears here with each step." testID="reseller-orders-empty" />
        ) : null}
        {orders.map((o) => (
          <ResellerOrderCard
            key={o.order_id}
            o={o}
            busy={!!busy[o.order_id]}
            note={notes[o.order_id]}
            offline={live.offline}
            onCancel={() => void onCancel(o)}
          />
        ))}
      </KeyboardAwareScroll>
    </View>
  );
}
