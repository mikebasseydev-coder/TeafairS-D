// The cart review (B7), presentational: each line with its packs and cartons
// (a stepper each) and Remove; the shop it goes to; how the shop pays (cash or
// transfer first (B8d: customers pay Teafair directly), or Monvelo trade credit when the shop qualifies, the
// panel composed by the route); the total; and Place order. Placing queues
// the order (and a Monvelo request behind it), so it works with no signal.
import { memo, useCallback, type ReactElement } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { naira } from "@/shared/format";
import { queueLabel, queueTone, type QueueStatus } from "@/shared/network/queue/queue-tone";
import { Badge, Banner, Button, ChoiceButtons, EmptyState, IconDisc, KeyboardAwareScroll, ScreenHeader, Stepper, Text, useTheme, Glyph, type ChoiceOption } from "@/shared/ui";
import { ProductThumb, unitLabel } from "../components/ProductCard";
import { ShopRow } from "../components/ShopPicker";
import type { OrderShop, Product } from "../services/catalogue-reply";
import { lineWords, roomFor, unitSize, MAX_UNITS_PER_LINE, type CartRow, type CartSummary, type PackUnit } from "../services/cart";
import { SETTLEMENTS, SETTLEMENT_WORDS, type Settlement } from "../services/catalogue-service";

const CONTENT_MAX = 720;

/** The confirmation follows the order's own queue entry (Redmi, 2026-12-10). */
const QUEUED_TITLE: Record<QueueStatus, (shop: string) => string> = {
  PENDING: (shop) => `Order for ${shop} is in the queue`,
  IN_FLIGHT: (shop) => `Sending the order for ${shop}`,
  DONE: (shop) => `Order for ${shop} is placed`,
  TERMINAL: (shop) => `The order for ${shop} needs attention`,
};
const QUEUED_LINE: Record<QueueStatus, string> = {
  PENDING: "It sends now, or as soon as this phone reconnects, once only.",
  IN_FLIGHT: "Sending now, once only.",
  DONE: "The server has it.",
  TERMINAL: "It was refused: the reason is in Needs attention.",
};

/** What the route's Monvelo panel found for the chosen shop. */
/** onboard: the shop can use Monvelo once its owner consents, in the panel (2026-12-08). */
export type MonveloChoice = { state: "unknown" | "checking" | "available" | "unavailable" | "onboard"; reason?: string | null };

export type CartViewProps = {
  summary: CartSummary;
  shop: OrderShop | null;
  onChooseShop: () => void;
  settlement: Settlement;
  onSettlement: (s: Settlement) => void;
  /** The ways the server allows for this shop (B8c); null: every way. */
  settlements?: readonly Settlement[] | null;
  monvelo: MonveloChoice;
  /** Monvelo's checkout panel for the chosen shop, composed by the route (A6 §15). */
  monveloPanel?: ReactElement | null;
  onStep: (p: Product, unit: PackUnit, delta: 1 | -1) => void;
  onRemove: (sku: string) => void;
  onSubmit: () => void;
  /** Set once the order is queued: the shop's name and whether Monvelo follows it. */
  queued?: { shop: string; total: number; monvelo: boolean; status: QueueStatus } | null;
  onDone: () => void;
  onBack: () => void;
  offline: boolean;
  safeBottom?: number;
  testID?: string;
};

const UnitStep = memo(function UnitStep({ row, unit, onStep }: { row: CartRow; unit: PackUnit; onStep: CartViewProps["onStep"] }) {
  const p = row.product;
  const count = unit === "CARTON" ? row.line.cartons : row.line.packs;
  const step = useCallback((d: 1 | -1) => onStep(p, unit, d), [onStep, p, unit]);
  return (
    <View className="flex-row items-center justify-between" style={{ gap: 12 }}>
      <Text variant="label" className="flex-1">
        {unit === "CARTON" ? "Cartons" : unitSize(p, "PACK") === 1 ? "Singles" : "Packs"}
        <Text variant="caption" color="muted">{`  ${unitLabel(p, unit).toLowerCase()}`}</Text>
      </Text>
      <Stepper
        value={count}
        onStep={step}
        atMax={roomFor(p, row.line, unit) < 1 || count >= MAX_UNITS_PER_LINE}
        unitWord={unit === "CARTON" ? "carton" : "pack"}
        itemWord={p.product_name}
        testID={`cart-${p.sku_code}-${unit === "CARTON" ? "cartons" : "packs"}`}
      />
    </View>
  );
});

const Line = memo(function Line({ row, onStep, onRemove }: { row: CartRow; onStep: CartViewProps["onStep"]; onRemove: (sku: string) => void }) {
  const { colors } = useTheme();
  const p = row.product;
  const hasCarton = unitSize(p, "CARTON") != null;
  return (
    <View className="rounded-lg border border-hairline bg-surface" style={{ padding: 12, gap: 12 }} testID={`cart-line-${p.sku_code}`}>
      <View className="flex-row" style={{ gap: 12 }}>
        <ProductThumb product={p} unit={row.line.cartons > 0 ? "CARTON" : "PACK"} size={56} />
        <View className="flex-1" style={{ minWidth: 0, gap: 2 }}>
          <Text variant="label">
            {p.product_name}
          </Text>
          <Text variant="caption" color="muted" testID={`cart-line-${p.sku_code}-words`}>
            {`${lineWords(row.line)} · ${row.bottles} units`}
          </Text>
          <Text variant="label" tabular testID={`cart-line-${p.sku_code}-total`}>
            {naira(row.total)}
          </Text>
        </View>
        <Pressable
          onPress={() => onRemove(p.sku_code)}
          accessibilityRole="button"
          accessibilityLabel={`Remove ${p.product_name}`}
          className="items-center justify-center rounded-full"
          style={{ width: 48, height: 48 }}
          testID={`cart-line-${p.sku_code}-remove`}
        >
          <Glyph name="trash" size={20} color={colors["ink-muted"]} />
        </Pressable>
      </View>
      {hasCarton ? <UnitStep row={row} unit="CARTON" onStep={onStep} /> : null}
      <UnitStep row={row} unit="PACK" onStep={onStep} />
    </View>
  );
});

export function settlementOptions(monvelo: MonveloChoice, allowed: readonly Settlement[] | null = null): ChoiceOption<Settlement>[] {
  return SETTLEMENTS.filter((s) => !allowed || allowed.includes(s)).map((s) => {
    if (s !== "MONVELO") return { key: s, label: SETTLEMENT_WORDS[s].label, sublabel: SETTLEMENT_WORDS[s].sub };
    const sub =
      monvelo.state === "available"
        ? SETTLEMENT_WORDS.MONVELO.sub
        : monvelo.state === "onboard"
          ? "The shop's consent first, below"
        : monvelo.state === "checking"
          ? "Checking the shop…"
          : monvelo.state === "unknown"
            ? "Needs a connection to check the shop"
            : `Not today: ${monvelo.reason ?? "the shop does not qualify"}`;
    return { key: s, label: SETTLEMENT_WORDS.MONVELO.label, sublabel: sub, disabled: monvelo.state !== "available" && monvelo.state !== "onboard" };
  });
}

export function CartView(p: CartViewProps) {
  if (p.queued) {
    return (
      <ScrollView className="flex-1 bg-canvas" contentContainerStyle={{ padding: 16, paddingBottom: 32 + (p.safeBottom ?? 0) }} testID={p.testID ?? "cart"}>
        <View style={{ width: "100%", maxWidth: CONTENT_MAX, alignSelf: "center", gap: 16 }}>
          <View className="items-center rounded-lg border border-hairline bg-surface" style={{ padding: 24, gap: 12 }} testID="cart-queued">
            <IconDisc name="check" size={56} />
            <Text variant="title" style={{ textAlign: "center" }}>
              {QUEUED_TITLE[p.queued.status](p.queued.shop)}
            </Text>
            <Badge tone={queueTone[p.queued.status]} label={queueLabel[p.queued.status]} testID="cart-queued-status" />
            <Text variant="body" color="muted" style={{ textAlign: "center" }}>
              {`${naira(p.queued.total)}. ${QUEUED_LINE[p.queued.status]}`}
            </Text>
            {p.queued.monvelo ? (
              <Text variant="body" color="muted" style={{ textAlign: "center" }} testID="cart-queued-monvelo">
                The Monvelo request follows the order in the queue.
              </Text>
            ) : null}
            <Text variant="caption" color="muted" style={{ textAlign: "center" }}>
              If the order is refused, it moves to Needs attention with the reason.
            </Text>
          </View>
          {p.offline && (p.queued.status === "PENDING" || p.queued.status === "IN_FLIGHT") ? <Banner tone="warning" title="Offline — will send when connected" message="The order waits on this phone, once only, and sends by itself." testID="cart-queued-offline" /> : null}
          <Button label="Start a new order" onPress={p.onDone} testID="cart-new-order" />
        </View>
      </ScrollView>
    );
  }

  const { summary, onStep, onRemove } = p;
  const monveloBlocked = p.settlement === "MONVELO" && p.monvelo.state !== "available";
  const canSubmit = summary.rows.length > 0 && p.shop != null && !monveloBlocked;
  const why = !p.shop
    ? "Choose the shop first."
    : summary.rows.length === 0
      ? "The cart is empty."
      : monveloBlocked
        ? p.monvelo.state === "onboard"
          ? "Give the shop's Monvelo consent above, then place the order."
          : "Monvelo is not available for this shop now."
        : null;
  return (
    <View className="flex-1 bg-canvas" testID={p.testID ?? "cart"}>
      <KeyboardAwareScroll contentContainerStyle={{ padding: 16 }} paddingBottom={32 + (p.safeBottom ?? 0)}>
        <View style={{ width: "100%", maxWidth: CONTENT_MAX, alignSelf: "center", gap: 16 }}>
          <View className="flex-row">
            <Button label="Back" icon="back" variant="secondary" onPress={p.onBack} testID="cart-back" />
          </View>
          <ScreenHeader
            title="Review cart"
            subtitle={summary.rows.length ? `${summary.units} item${summary.units === 1 ? "" : "s"} · ${summary.bottles} units` : "Nothing in the cart yet"}
            subtitleTestID="cart-subtitle"
            pills={p.offline ? [{ tone: "warning", label: "Offline · it will queue", testID: "cart-status" }] : undefined}
          />
          {summary.rows.length === 0 ? (
            <EmptyState title="The cart is empty" message="Add packs or cartons from the catalogue." action={{ label: "Back to the catalogue", onPress: p.onBack }} testID="cart-empty" />
          ) : (
            <View style={{ gap: 12 }} testID="cart-lines">
              {summary.rows.map((r) => (
                <Line key={r.product.sku_code} row={r} onStep={onStep} onRemove={onRemove} />
              ))}
            </View>
          )}

          <View style={{ gap: 8 }}>
            <Text variant="heading" accessibilityRole="header">
              Deliver to
            </Text>
            <ShopRow shop={p.shop} onChange={p.onChooseShop} testID="cart-shop" />
          </View>

          <View style={{ gap: 8 }}>
            <Text variant="heading" accessibilityRole="header">
              How the shop pays
            </Text>
            <ChoiceButtons options={settlementOptions(p.monvelo, p.settlements ?? null)} value={p.settlement} onChange={p.onSettlement} label="How the shop pays" testIDPrefix="settle" direction="column" selected="strong" />
            {p.monveloPanel ?? null}
          </View>

          <View className="rounded-lg border border-hairline bg-surface" style={{ padding: 16, gap: 8 }} testID="cart-total-card">
            <View className="flex-row items-center justify-between" style={{ gap: 12 }}>
              <Text variant="label">Subtotal at today&apos;s trade price</Text>
              <Text variant="label" tabular testID="cart-subtotal">
                {naira(summary.subtotal)}
              </Text>
            </View>
            <View className="flex-row items-center justify-between" style={{ gap: 12 }}>
              <Text variant="heading">Order total</Text>
              <Text variant="title" tabular testID="cart-total">
                {naira(summary.subtotal)}
              </Text>
            </View>
            <Text variant="caption" color="muted">
              No delivery fee on trade orders. The order is priced when it sends, and its stock is held until midnight, Lagos time.
            </Text>
          </View>

          {why && summary.rows.length > 0 ? <Banner tone="info" title={why} testID="cart-why" /> : null}
          <Button label={`Place order · ${naira(summary.subtotal)}`} onPress={p.onSubmit} disabled={!canSubmit} arrow testID="cart-submit" />
        </View>
      </KeyboardAwareScroll>
    </View>
  );
}
