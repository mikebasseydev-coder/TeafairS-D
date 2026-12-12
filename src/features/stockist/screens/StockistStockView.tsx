// The STOCKIST's Stock (B8b): what each depot holds per product, out and low
// first. Pure. "Available" is on hand less what orders hold; "low" is under
// one carton. Read-only: receipts and adjustments are TeafairWeb's, citing a
// STOCK decision (A6 §16.4).
import { ScrollView, View } from "react-native";
import type { AppError } from "@/shared/network/errors";
import { day, qty } from "@/shared/format";
import { Badge, Banner, Card, EmptyState, SkeletonList, Text, TileCaption } from "@/shared/ui";
import { stockistRefusal, type StockistStock, type StockRow } from "../services/stockist-reply";

export type StockistStockViewProps = {
  view: StockistStock | null;
  error: AppError | null;
  loading: boolean;
  offline: boolean;
  onRefresh: () => void;
  testID?: string;
};

const STATE: Record<StockRow["state"], { label: string; tone: "danger" | "warning" | "success" }> = {
  out: { label: "Out", tone: "danger" },
  low: { label: "Low", tone: "warning" },
  in_stock: { label: "In stock", tone: "success" },
};

function Row({ r }: { r: StockRow }) {
  const s = STATE[r.state];
  return (
    <Card testID={`stock-${r.sku_code}`}>
      <View style={{ gap: 4 }}>
        <View className="flex-row flex-wrap items-center justify-between" style={{ gap: 8 }}>
          <Text variant="body" style={{ flexShrink: 1 }}>
            {r.product_name}
            {r.size_label ? ` ${r.size_label}` : ""}
          </Text>
          <Badge tone={s.tone} label={s.label} testID={`stock-state-${r.sku_code}`} />
        </View>
        <Text variant="heading" tabular testID={`stock-available-${r.sku_code}`}>
          {qty(String(r.available))} available
        </Text>
        <TileCaption>
          {qty(String(r.on_hand))} on hand · {qty(String(r.reserved))} held for orders
          {r.carton_units ? ` · carton of ${r.carton_units}` : ""}
        </TileCaption>
        {r.nearest_expiry ? <TileCaption>Earliest expiry {day(r.nearest_expiry)}</TileCaption> : null}
      </View>
    </Card>
  );
}

export function StockistStockView(p: StockistStockViewProps) {
  const items = p.view?.items ?? [];
  return (
    <ScrollView className="flex-1 bg-canvas" contentContainerStyle={{ padding: 16, paddingBottom: 24, gap: 12 }} testID={p.testID ?? "stockist-stock"}>
      <Text variant="title">Depot stock</Text>
      {p.offline ? <Banner tone="warning" title="Unavailable offline" message="Stock figures return when this phone is back online." testID="stockist-stock-offline" /> : null}
      {p.error && !p.offline ? (
        <Banner tone="danger" title={stockistRefusal(p.error)} action={{ label: "Try again", onPress: p.onRefresh }} testID="stockist-stock-error" />
      ) : null}
      {p.loading && !p.view ? <SkeletonList rows={3} testID="stockist-stock-loading" /> : null}
      {p.view && items.length === 0 ? <EmptyState title="No stock recorded" message="Receipts posted in TeafairWeb appear here." testID="stockist-stock-empty" /> : null}
      {items.map((r) => (
        <Row key={`${r.warehouse_id}:${r.sku_code}`} r={r} />
      ))}
    </ScrollView>
  );
}
