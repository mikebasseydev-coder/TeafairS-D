// A fulfilment desk's Stock (B8b, B8c): what each depot or warehouse holds
// per product, out and low first. Pure. "Available" is on hand less what orders hold; "low" is under
// one carton. Read-only: receipts and adjustments are TeafairWeb's, citing a
// STOCK decision (A6 §16.4).
import { ScrollView, View } from "react-native";
import type { AppError } from "@/shared/network/errors";
import { day, qty } from "@/shared/format";
import { Badge, Banner, Card, EmptyState, SkeletonList, Text, TileCaption } from "@/shared/ui";
import { deskRefusal, type Desk, type DeskStock, type StockRow } from "../services/desk-reply";

export type DeskStockViewProps = {
  desk: Desk;
  view: DeskStock | null;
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

function Row({ r, site, tid }: { r: StockRow; site?: string; tid: string }) {
  const s = STATE[r.state];
  return (
    <Card testID={`stock-${tid}`}>
      <View style={{ gap: 4 }}>
        <View className="flex-row flex-wrap items-center justify-between" style={{ gap: 8 }}>
          <Text variant="body" style={{ flexShrink: 1 }}>
            {r.product_name}
            {r.size_label ? ` ${r.size_label}` : ""}
          </Text>
          <Badge tone={s.tone} label={s.label} testID={`stock-state-${tid}`} />
        </View>
        <Text variant="heading" tabular testID={`stock-available-${tid}`}>
          {qty(String(r.available))} available
        </Text>
        <TileCaption>
          {qty(String(r.on_hand))} on hand · {qty(String(r.reserved))} held for orders
          {r.carton_units ? ` · carton of ${r.carton_units}` : ""}
        </TileCaption>
        {site ? <TileCaption>{site}</TileCaption> : null}
        {r.nearest_expiry ? <TileCaption>Earliest expiry {day(r.nearest_expiry)}</TileCaption> : null}
      </View>
    </Card>
  );
}

export function DeskStockView(p: DeskStockViewProps) {
  const items = p.view?.items ?? [];
  const id = p.desk === "depot" ? "stockist" : "warehouse";
  const names = new Map((p.view?.sites ?? []).map((w) => [w.id, w.name]));
  return (
    <ScrollView className="flex-1 bg-canvas" contentContainerStyle={{ padding: 16, paddingBottom: 24, gap: 12 }} testID={p.testID ?? `${id}-stock`}>
      <Text variant="title">{p.desk === "depot" ? "Depot stock" : "Warehouse stock"}</Text>
      {p.offline ? <Banner tone="warning" title="Unavailable offline" message="Stock figures return when this phone is back online." testID={`${id}-stock-offline`} /> : null}
      {p.error && !p.offline ? (
        <Banner tone="danger" title={deskRefusal(p.error)} action={{ label: "Try again", onPress: p.onRefresh }} testID={`${id}-stock-error`} />
      ) : null}
      {p.loading && !p.view ? <SkeletonList rows={3} testID={`${id}-stock-loading`} /> : null}
      {p.view && items.length === 0 ? <EmptyState title="No stock recorded" message="Receipts posted in TeafairWeb appear here." testID={`${id}-stock-empty`} /> : null}
      {items.map((r) => (
        <Row key={`${r.warehouse_id}:${r.sku_code}`} r={r} site={names.size > 1 ? names.get(r.warehouse_id) : undefined}
          tid={p.desk === "depot" ? r.sku_code : `${r.warehouse_id}-${r.sku_code}`}
        />
      ))}
    </ScrollView>
  );
}
