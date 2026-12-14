// The stockist depots' consignment stock, as the logistics manager and the
// TENANT_ADMIN see it (B8d). Pure. First the orders waiting on a gate: those
// Finance has not cleared (read-only) and those Finance cleared that wait for
// the LM's release (a Release button, the LM only). Then each depot: its
// stockist, its SLA, its stock value at wholesale, and per product what is on
// hand, held for orders, out for delivery and available, with the last
// movement. Never a phone. At 360 dp each card stacks; nothing is cut.
import { ScrollView, View } from "react-native";
import type { AppError } from "@/shared/network/errors";
import { lagosTime, naira, qty } from "@/shared/format";
import { Badge, Banner, Button, Card, EmptyState, SectionHead, SkeletonList, StatCell, StatStrip, Text, TileCaption } from "@/shared/ui";
import { consignmentRefusal, depotValue, feeWords,
  percentWords, type DepotItem, type DepotStock, type ReleaseOrder, type StockistInventory } from "../services/consignment-reply";

export type ReleaseNote = { tone: "success" | "danger"; words: string };

export type StockistInventoryViewProps = {
  view: StockistInventory | null;
  error: AppError | null;
  loading: boolean;
  offline: boolean;
  busy: Record<string, boolean>;
  notes: Record<string, ReleaseNote | undefined>;
  onRelease: (o: ReleaseOrder) => void;
  onRefresh: () => void;
  testID?: string;
};

function ReleaseCard({ o, p }: { o: ReleaseOrder; p: StockistInventoryViewProps }) {
  const note = p.notes[o.order_id];
  const finance = o.stage === "AWAITING_FINANCE";
  return (
    <Card testID={`release-${o.reference}`}>
      <View style={{ gap: 8 }}>
        <View style={{ gap: 4 }}>
          <View className="flex-row flex-wrap items-center justify-between" style={{ gap: 8 }}>
            <Text variant="heading" tabular style={{ letterSpacing: 0.5 }}>
              {o.reference}
            </Text>
            <Text variant="heading" tabular>
              {naira(o.total_amount)}
            </Text>
          </View>
          <Text variant="body">{o.shop_name}</Text>
          <TileCaption>
            {o.depot} · {qty(String(o.units))} units · {lagosTime(o.placed_at)}
          </TileCaption>
        </View>
        <View className="flex-row flex-wrap" style={{ gap: 8 }}>
          {finance ? (
            <Badge tone="warning" label="Awaiting Finance" testID={`release-stage-${o.reference}`} />
          ) : (
            <Badge tone="success" label={`Paid · ${o.transfer_reference ?? "cleared"}`} testID={`release-stage-${o.reference}`} />
          )}
        </View>
        {finance ? <TileCaption>Release opens once Finance clears the payment.</TileCaption> : null}
        {!finance && p.view?.can_release ? (
          o.can_release ? (
            <Button
              label="Release stock to the depot"
              onPress={() => p.onRelease(o)}
              busy={!!p.busy[o.order_id]}
              disabled={p.offline || !!p.busy[o.order_id]}
              testID={`release-button-${o.reference}`}
            />
          ) : (
            <TileCaption testID={`release-blocked-${o.reference}`}>You cannot release this order: you sold it, or the depot has no active SLA.</TileCaption>
          )
        ) : null}
        {note ? <Banner tone={note.tone} title={note.words} testID={`release-note-${o.reference}`} /> : null}
      </View>
    </Card>
  );
}

function ItemRow({ i, tid }: { i: DepotItem; tid: string }) {
  const tone = i.available <= 0 ? "danger" : "success";
  return (
    <View style={{ gap: 2, paddingTop: 8 }} className="border-t border-hairline" testID={`depot-item-${tid}`}>
      <View className="flex-row flex-wrap items-center justify-between" style={{ gap: 8 }}>
        <Text variant="body" style={{ flexShrink: 1 }}>
          {i.product_name}
          {i.size_label ? ` ${i.size_label}` : ""}
        </Text>
        <Badge tone={tone} label={`${qty(String(i.available))} available`} testID={`depot-available-${tid}`} />
      </View>
      <TileCaption testID={`depot-figures-${tid}`}>
        {qty(String(i.on_hand))} on hand · {qty(String(i.reserved))} held · {qty(String(i.in_transit))} out for delivery
      </TileCaption>
      <TileCaption>
        {naira(i.unit_value)} a unit · {naira(i.stock_value)} on hand
        {i.last_movement_at ? ` · moved ${lagosTime(i.last_movement_at)}` : " · no movement yet"}
      </TileCaption>
    </View>
  );
}

function DepotCard({ d }: { d: DepotStock }) {
  const tid = d.warehouse_id.slice(0, 8);
  return (
    <Card testID={`depot-${tid}`}>
      <View style={{ gap: 8 }}>
        <View style={{ gap: 4 }}>
          <View className="flex-row flex-wrap items-center justify-between" style={{ gap: 8 }}>
            <Text variant="heading" style={{ flexShrink: 1 }}>
              {d.name}
            </Text>
            <Text variant="heading" tabular testID={`depot-value-${tid}`}>
              {naira(depotValue(d))}
            </Text>
          </View>
          <TileCaption>
            {[d.stockist ? `Stockist ${d.stockist}` : "No stockist named", d.territory].filter(Boolean).join(" · ")}
            {d.stockist_active ? "" : " · stockist not active"}
          </TileCaption>
          {d.sla ? (
            <TileCaption testID={`depot-sla-${tid}`}>
              SLA since {d.sla.starts_on}: {feeWords(d.sla)}; shrinkage tolerance {percentWords(d.sla.shrinkage_tolerance_bps)} a product
            </TileCaption>
          ) : (
            <View className="flex-row">
              <Badge tone="warning" label="No active SLA: nothing is released" testID={`depot-no-sla-${tid}`} />
            </View>
          )}
        </View>
        {d.items.length === 0 ? <TileCaption>No consignment stock recorded.</TileCaption> : d.items.map((i) => <ItemRow key={i.sku_code} i={i} tid={`${tid}-${i.sku_code}`} />)}
      </View>
    </Card>
  );
}

export function StockistInventoryView(p: StockistInventoryViewProps) {
  const v = p.view;
  const finance = v ? v.to_release.filter((o) => o.stage === "AWAITING_FINANCE") : [];
  const release = v ? v.to_release.filter((o) => o.stage === "AWAITING_RELEASE") : [];
  const total = v ? v.depots.reduce((s, d) => s + depotValue(d), 0) : 0;
  return (
    <ScrollView className="flex-1 bg-canvas" contentContainerStyle={{ padding: 16, paddingBottom: 24, gap: 16 }} testID={p.testID ?? "stockist-inventory"}>
      <View style={{ gap: 4 }}>
        <Text variant="title">Stockist depots</Text>
        <TileCaption>{"Consignment stock held under each stockist's SLA, live. A depot ships only what Finance cleared and logistics released."}</TileCaption>
      </View>
      {p.offline ? <Banner tone="warning" title="Unavailable offline" message="Depot stock and releases need a connection." testID="inventory-offline" /> : null}
      {p.error && !p.offline ? (
        <Banner tone="danger" title={consignmentRefusal(p.error)} action={{ label: "Try again", onPress: p.onRefresh }} testID="inventory-error" />
      ) : null}
      {p.loading && !v ? <SkeletonList rows={3} testID="inventory-loading" /> : null}
      {v ? (
        <>
          <StatStrip testID="inventory-stats">
            <StatCell label="To release" value={String(release.length)} testID="inventory-stat-release" />
            <StatCell label="Awaiting Finance" value={String(finance.length)} testID="inventory-stat-finance" />
            <StatCell label="Depot stock" value={naira(total)} note={`${v.depots.length} depot${v.depots.length === 1 ? "" : "s"}`} testID="inventory-stat-value" />
          </StatStrip>
          <View style={{ gap: 8 }} testID="inventory-to-release">
            <SectionHead title={v.can_release ? "To release" : "Waiting on a gate"} count={release.length + finance.length} note="Paid orders first" />
            {release.length + finance.length === 0 ? (
              <TileCaption>No depot order is waiting.</TileCaption>
            ) : (
              [...release, ...finance].map((o) => <ReleaseCard key={o.order_id} o={o} p={p} />)
            )}
          </View>
          <View style={{ gap: 8 }} testID="inventory-depots">
            <SectionHead title="Depots" count={v.depots.length} />
            {v.depots.length === 0 ? (
              <EmptyState title="No stockist depot" message="Depots appear here once a client service manager names a stockist." testID="inventory-no-depot" />
            ) : (
              v.depots.map((d) => <DepotCard key={d.warehouse_id} d={d} />)
            )}
          </View>
        </>
      ) : null}
    </ScrollView>
  );
}
