// The DSA's home (B9): the premise retailers they supervise, their orders,
// and the commission: pending until each code is verified, then earned.
// Retailers and Orders are a tab away.
import { View } from "react-native";
import { count, naira } from "@/shared/format";
import { Banner, Button, KeyboardAwareScroll, SectionHead, SkeletonList, StatCell, StatStrip, Text, TileCaption } from "@/shared/ui";
import { useDsaWorkspace } from "../hooks/use-dsa-workspace";
import { dsaRefusal } from "../services/dsa-reply";

export function DsaHomeScreen({ onRetailers, onOrders, testID }: { onRetailers: () => void; onOrders: () => void; testID?: string }) {
  const live = useDsaWorkspace();
  const v = live.view;
  const open = v ? v.orders.filter((o) => o.stage !== "COMPLETED" && o.stage !== "CANCELLED").length : 0;
  const paired = v ? v.retailers.filter((r) => r.pairings.length > 0).length : 0;
  return (
    <View className="flex-1 bg-canvas">
      <KeyboardAwareScroll contentContainerStyle={{ padding: 16, gap: 16 }} paddingBottom={24} testID={testID ?? "dsa-home"}>
        <View style={{ gap: 4 }}>
          <Text variant="title">Overview</Text>
          <TileCaption>Premise retailers in your territory, their orders and your commission.</TileCaption>
        </View>
        {live.error && !live.offline ? (
          <Banner tone="danger" title={dsaRefusal(live.error)} action={{ label: "Try again", onPress: live.refresh }} testID="dsa-home-error" />
        ) : null}
        {live.offline && !v ? <Banner tone="warning" title="Offline" message="Your overview appears when this phone is back online." /> : null}
        {live.loading && !v ? <SkeletonList rows={3} /> : null}
        {v ? (
          <>
            <View style={{ gap: 8 }}>
              <SectionHead title="Retailers" />
              <StatStrip testID="dsa-retailers-stats">
                <StatCell label="Retailers" value={count(v.retailers.length)} testID="dsa-retailers-count" />
                <StatCell label="Paired" value={count(paired)} note="with a nearby shop" testID="dsa-paired-count" />
              </StatStrip>
              <Button label="Retailers" variant="secondary" onPress={onRetailers} testID="dsa-open-retailers" />
            </View>
            <View style={{ gap: 8 }}>
              <SectionHead title="Commission" note="Earned once the code is verified" />
              <StatStrip testID="dsa-earnings">
                <StatCell label="Pending" value={naira(v.earnings.pending)} note={`on ${naira(v.earnings.pending_value)} of goods`} testID="dsa-pending" />
                <StatCell label="Earned" value={naira(v.earnings.earned)} note={`${count(v.earnings.orders_earned)} orders`} testID="dsa-earned" />
              </StatStrip>
            </View>
            <View style={{ gap: 8 }}>
              <SectionHead title="Orders" />
              <TileCaption testID="dsa-open-count">
                {count(open)} open of {count(v.orders.length)} recent
              </TileCaption>
              <Button label="See orders" variant="secondary" onPress={onOrders} testID="dsa-open-orders" />
            </View>
          </>
        ) : null}
      </KeyboardAwareScroll>
    </View>
  );
}
