// Book Order (B9): the premise retailer picks how the goods reach them
// (a paired shop's shelf, the stockist depot, or a dispatch to the premise),
// the shop for a pickup, and whole packs at the wholesale price. Every order
// is a bank transfer cleared by Finance first; it goes through the offline
// queue. With no signal the shelf saved on this phone is shown with its time
// and the order still queues (Redmi 1.7, 2026-12-15). At 360 dp the steps
// stack; the total and the button stay above the keyboard.
import { useFocusEffect } from "expo-router";
import { useCallback, useMemo, useState } from "react";
import { View } from "react-native";
import { lagosTime, naira } from "@/shared/format";
import { Banner, Button, Card, ChoiceButtons, EmptyState, KeyboardAwareScroll, SectionHead, SkeletonList, Stepper, Text, TileCaption } from "@/shared/ui";
import {
  MODE_WORDS,
  availableFor,
  availableModes,
  cartLines,
  cartRefusal,
  cartTotal,
  resellerRefusal,
  type Cart,
  type FulfilmentMode,
  type PremiseItem,
} from "../services/reseller-reply";
import { usePremiseEntries } from "../hooks/use-premise-landed";
import { usePremiseShelf } from "../hooks/use-premise-shelf";
import { queuePremiseOrder } from "../services/reseller-service";

function PremiseItemRow({ item, mode, packs, onStep }: { item: PremiseItem; mode: FulfilmentMode; packs: number; onStep: (d: 1 | -1) => void }) {
  const avail = availableFor(item, mode);
  const atMax = avail !== null && (packs + 1) * item.pack_units > avail;
  return (
    <Card testID={`premise-item-${item.sku_code}`}>
      <View className="flex-row items-center justify-between" style={{ gap: 12 }}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text variant="body">
            {item.product_name}
            {item.size_label ? ` ${item.size_label}` : ""}
          </Text>
          <TileCaption>
            {naira(item.unit_price)} a unit · pack of {item.pack_units}
          </TileCaption>
          <TileCaption testID={`premise-item-avail-${item.sku_code}`}>
            {avail === null ? "From the shop's shelf" : avail > 0 ? `${avail} available` : "Out of stock there"}
          </TileCaption>
        </View>
        <Stepper value={packs} onStep={onStep} atMax={atMax} unitWord="pack" itemWord={item.product_name} testID={`premise-step-${item.sku_code}`} />
      </View>
    </Card>
  );
}

export function BookOrderScreen({ onPlaced, testID }: { onPlaced: () => void; testID?: string }) {
  const live = usePremiseShelf();
  const refresh = live.refresh;
  const entries = usePremiseEntries();
  useFocusEffect(
    useCallback(() => {
      refresh();
    }, [refresh]),
  );
  const [picked, setPicked] = useState<FulfilmentMode | null>(null);
  const [shopPicked, setShopPicked] = useState<string | null>(null);
  const [cart, setCart] = useState<Cart>({});
  const [placed, setPlaced] = useState<{ words: string; id: string } | null>(null);
  const [failed, setFailed] = useState<string | null>(null);

  const c = live.catalogue;
  const placedEntry = placed ? entries.find((e) => e.id === placed.id) : undefined;
  const placedWaiting = placedEntry?.status === "PENDING" || placedEntry?.status === "IN_FLIGHT";
  const modes = useMemo(() => (c ? availableModes(c) : []), [c]);
  const mode = picked && modes.includes(picked) ? picked : (modes[0] ?? null);
  const shopId = mode === "SHOP_PICKUP" ? (shopPicked ?? (c?.shops.length === 1 ? c.shops[0].shop_id : null)) : null;
  const items = c?.items ?? [];
  const total = cartTotal(items, cart);
  const why = c ? cartRefusal(items, cart, mode, shopId) : null;

  const step = (sku: string, d: 1 | -1) => {
    setPlaced(null);
    setCart((s) => ({ ...s, [sku]: Math.max(0, (s[sku] ?? 0) + d) }));
  };

  const onPlace = () => {
    if (!c || !mode || why) return;
    try {
      const id = queuePremiseOrder({ lines: cartLines(items, cart), mode, shopId, totalWords: naira(total) });
      setCart({});
      setFailed(null);
      setPlaced({ words: `${naira(total)} · ${MODE_WORDS[mode].label}`, id });
      onPlaced();
    } catch (e) {
      setFailed(e instanceof Error ? e.message : "The order could not be queued.");
    }
  };

  return (
    <View className="flex-1 bg-canvas">
      <KeyboardAwareScroll contentContainerStyle={{ padding: 16, gap: 16 }} paddingBottom={24} revealBelow={120} testID={testID ?? "book-order"}>
        <View style={{ gap: 4 }}>
          <Text variant="title">Book an order</Text>
          <TileCaption>You pay Teafair by bank transfer first. The goods move once Finance confirms it.</TileCaption>
        </View>
        {placed ? <Banner tone="success" title="Order queued" message={`${placed.words}. It is placed as soon as this phone is online.`} testID="book-placed" /> : null}
        {placed && live.offline && placedWaiting ? (
          <Banner tone="warning" title="Offline — will send when connected" message="The order waits on this phone, once only, and sends by itself." testID="book-queued-offline" />
        ) : null}
        {failed ? <Banner tone="danger" title={failed} testID="book-failed" /> : null}
        {live.error && !live.offline ? (
          <Banner tone="danger" title={resellerRefusal(live.error)} action={{ label: "Try again", onPress: refresh }} testID="book-error" />
        ) : null}
        {live.offline && !c ? <Banner tone="warning" title="Offline" message="The shelf appears when this phone is back online." testID="book-offline-empty" /> : null}
        {live.source === "saved" && live.savedAt ? (
          <Banner
            tone="warning"
            title={`${live.offline ? "Offline · " : ""}Prices and stock as read at ${lagosTime(new Date(live.savedAt).toISOString())}`}
            message="You can still place the order. Teafair checks prices and stock when it sends."
            testID="book-saved"
          />
        ) : null}
        {live.loading && !c ? <SkeletonList rows={4} /> : null}
        {c && modes.length === 0 ? (
          <EmptyState title="Nothing to book yet" message="Ask your direct sales agent to pair a nearby shop with your premise." testID="book-no-modes" />
        ) : null}
        {c && mode ? (
          <>
            <View style={{ gap: 8 }}>
              <SectionHead title="How it reaches you" />
              <ChoiceButtons
                options={modes.map((m) => ({ key: m, label: MODE_WORDS[m].label, sublabel: MODE_WORDS[m].sub }))}
                value={mode}
                onChange={(m) => {
                  setPicked(m);
                  setPlaced(null);
                }}
                label="Fulfilment"
                testIDPrefix="book-mode"
                direction="column"
              />
              {mode === "STOCKIST_PICKUP" && c.depot ? <TileCaption>Collect at {c.depot}</TileCaption> : null}
              {mode === "DIRECT_DISPATCH" && c.warehouse ? <TileCaption>Dispatched from {c.warehouse}</TileCaption> : null}
            </View>
            {mode === "SHOP_PICKUP" ? (
              <View style={{ gap: 8 }}>
                <SectionHead title="Collect from" />
                <ChoiceButtons
                  options={c.shops.map((s) => ({ key: s.shop_id, label: s.shop_name, sublabel: s.address ?? undefined }))}
                  value={shopId}
                  onChange={setShopPicked}
                  label="Shop"
                  testIDPrefix="book-shop"
                  direction="column"
                />
              </View>
            ) : null}
            <View style={{ gap: 8 }}>
              <SectionHead title="Products" note="Whole packs, wholesale price" />
              {items.map((i) => (
                <PremiseItemRow key={i.sku_code} item={i} mode={mode} packs={cart[i.sku_code] ?? 0} onStep={(d) => step(i.sku_code, d)} />
              ))}
            </View>
            <Card testID="book-summary">
              <View style={{ gap: 8 }}>
                <View className="flex-row items-center justify-between">
                  <Text variant="heading">Total</Text>
                  <Text variant="heading" tabular testID="book-total">
                    {naira(total)}
                  </Text>
                </View>
                <TileCaption>Bank transfer first, cleared by Finance</TileCaption>
                {why && total > 0 ? <TileCaption testID="book-why">{why}</TileCaption> : null}
                <Button label="Place order" icon="cart" onPress={onPlace} disabled={!!why} testID="book-place" />
              </View>
            </Card>
          </>
        ) : null}
      </KeyboardAwareScroll>
    </View>
  );
}
