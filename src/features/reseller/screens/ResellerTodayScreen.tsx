// The premise retailer's Today (B9): the premise and its DSA, today's orders,
// what is waiting (Finance, in progress, ready to collect) and the earnings:
// pending until the 6-digit code is verified, then earned. Live, read again
// on focus.
import { useFocusEffect } from "expo-router";
import { useCallback } from "react";
import { View } from "react-native";
import { useClaims } from "@/features/auth";
import { count, naira } from "@/shared/format";
import { useLiveRead } from "@/shared/network/live-read";
import { Banner, Button, Card, KeyboardAwareScroll, SectionHead, SkeletonList, StatCell, StatStrip, Text, TileCaption } from "@/shared/ui";
import { usePremiseLanded } from "../hooks/use-premise-landed";
import { resellerRefusal, type ResellerHome } from "../services/reseller-reply";
import { readResellerHome } from "../services/reseller-service";

const KIND_WORDS: Record<string, string> = {
  SHOP: "Shop",
  MALL: "Mall kiosk",
  SCHOOL: "School",
  OFFICE: "Office",
  MARKET: "Market stall",
  HOSPITAL: "Hospital",
  OTHER: "Premise",
};

function HomeBody({ v, onBook, onOrders }: { v: ResellerHome; onBook: () => void; onOrders: () => void }) {
  const bookable = v.modes.SHOP_PICKUP || v.modes.STOCKIST_PICKUP || v.modes.DIRECT_DISPATCH;
  return (
    <>
      <Card testID="reseller-premise">
        <View style={{ gap: 4 }}>
          <Text variant="heading">{v.premise?.name ?? "Your premise"}</Text>
          {v.premise ? (
            <TileCaption>
              {KIND_WORDS[v.premise.kind] ?? v.premise.kind} · {v.premise.address}
            </TileCaption>
          ) : null}
          <TileCaption testID="reseller-dsa">{v.dsa ? `Your direct sales agent: ${v.dsa}` : "No direct sales agent yet"}</TileCaption>
          <TileCaption>
            {v.shops.length === 0 ? "No paired shop yet" : `Paired with ${v.shops.map((s) => s.shop_name).join(", ")}`}
          </TileCaption>
        </View>
      </Card>
      {!v.email_on_file ? (
        <Banner tone="warning" title="No verified email" message="Pickup codes go to your email; ask your DSA to help verify it." testID="reseller-no-email" />
      ) : null}
      <Button label="Book an order" icon="plus" onPress={onBook} disabled={!bookable} testID="reseller-book" />
      <View style={{ gap: 8 }}>
        <SectionHead title="Today" />
        <StatStrip testID="reseller-today">
          <StatCell label="Orders" value={count(v.today.orders)} testID="reseller-today-orders" />
          <StatCell label="Value" value={naira(v.today.value)} testID="reseller-today-value" />
        </StatStrip>
      </View>
      <View style={{ gap: 8 }}>
        <SectionHead title="Open orders" note="Tap Orders for each one" />
        <StatStrip testID="reseller-open">
          <StatCell label="Awaiting Finance" value={count(v.open.awaiting_finance)} testID="reseller-open-finance" />
          <StatCell label="Ready to collect" value={count(v.open.ready_for_pickup)} testID="reseller-open-ready" />
        </StatStrip>
        <TileCaption>{count(v.open.in_progress)} being prepared or on the way</TileCaption>
        <Button label="See orders" variant="secondary" onPress={onOrders} testID="reseller-open-orders" />
      </View>
      <View style={{ gap: 8 }}>
        <SectionHead title="Earnings" note="Earned once the code is verified" />
        <StatStrip testID="reseller-earnings">
          <StatCell label="Pending" value={naira(v.earnings.pending)} note={`on ${naira(v.earnings.pending_value)} of goods`} testID="reseller-earned-pending" />
          <StatCell label="Earned" value={naira(v.earnings.earned)} note={`${naira(v.earnings.earned_this_month)} this month`} testID="reseller-earned" />
        </StatStrip>
      </View>
    </>
  );
}

export function ResellerTodayScreen({ onBook, onOrders, testID }: { onBook: () => void; onOrders: () => void; testID?: string }) {
  const { activeTenantId } = useClaims();
  const live = useLiveRead(activeTenantId ? `reseller-home:${activeTenantId}` : null, readResellerHome);
  const refresh = live.refresh;
  usePremiseLanded(refresh);
  useFocusEffect(
    useCallback(() => {
      refresh();
    }, [refresh]),
  );
  return (
    <View className="flex-1 bg-canvas">
      <KeyboardAwareScroll contentContainerStyle={{ padding: 16, gap: 16 }} paddingBottom={24} testID={testID ?? "reseller-today-screen"}>
        <Text variant="title">Today</Text>
        {live.offline && !live.view ? <Banner tone="warning" title="Offline" message="Your day appears when this phone is back online." /> : null}
        {live.error && !live.offline ? (
          <Banner tone="danger" title={resellerRefusal(live.error)} action={{ label: "Try again", onPress: refresh }} testID="reseller-home-error" />
        ) : null}
        {live.loading && !live.view ? <SkeletonList rows={4} /> : null}
        {live.view ? <HomeBody v={live.view} onBook={onBook} onOrders={onOrders} /> : null}
      </KeyboardAwareScroll>
    </View>
  );
}
