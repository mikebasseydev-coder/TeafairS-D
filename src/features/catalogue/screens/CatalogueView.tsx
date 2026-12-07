// The trade catalogue (B7), presentational. A field rep (ZSA, ASA) picks the
// shop, steps packs or cartons onto the cart and reviews it from the bar; a
// shop owner reads the same shelf with prices and stock and no stepper.
// Offline it shows the last catalogue read on this phone, with the time, so
// an order can still be built; the server prices and checks it when it sends.
import { useCallback, useMemo } from "react";
import { FlatList, View, useWindowDimensions, type ListRenderItem } from "react-native";
import type { AppError } from "@/shared/network/errors";
import { lagosTime } from "@/shared/format";
import { Banner, Button, ChoiceButtons, EmptyState, ScreenHeader, SkeletonList, type ChoiceOption, type HeaderPill } from "@/shared/ui";
import { CartBar, CART_BAR_HEIGHT } from "../components/CartBar";
import { ProductCard } from "../components/ProductCard";
import { ShopRow } from "../components/ShopPicker";
import type { Catalogue, OrderShop, Product } from "../services/catalogue-reply";
import type { Cart, CartSummary, PackUnit } from "../services/cart";

/** Two columns from a small tablet up; one readable column on a phone. */
export const TWO_COLUMN_MIN = 720;
const CONTENT_MAX = 1040;
export const ALL_BRANDS = "__all__";

export type CatalogueViewProps = {
  catalogue: Catalogue | null;
  /** Where the shelf came from: this read, or the copy saved on this phone. */
  source: "live" | "saved" | null;
  savedAt: number | null;
  loading: boolean;
  offline: boolean;
  error: AppError | null;
  onRefresh: () => void;
  cart: Cart;
  units: Record<string, PackUnit>;
  summary: CartSummary;
  brand: string;
  onBrand: (b: string) => void;
  onStep: (p: Product, unit: PackUnit, delta: 1 | -1) => void;
  onUnit: (sku: string, unit: PackUnit) => void;
  onReview: () => void;
  /** Field reps only: the shop the order is for. */
  shop?: OrderShop | null;
  onChooseShop?: () => void;
  onBack?: () => void;
  safeBottom?: number;
  testID?: string;
};

export function brandOptions(products: readonly Product[]): ChoiceOption<string>[] {
  const brands = [...new Set(products.map((p) => p.brand))];
  return [{ key: ALL_BRANDS, label: "All" }, ...brands.map((b) => ({ key: b, label: b }))];
}

export function CatalogueView(p: CatalogueViewProps) {
  const { width } = useWindowDimensions();
  const columns = width >= TWO_COLUMN_MIN ? 2 : 1;
  const products = p.catalogue?.products ?? null;
  const canOrder = p.catalogue?.canOrder ?? false;
  const shown = useMemo(
    () => (products ? (p.brand === ALL_BRANDS ? products : products.filter((x) => x.brand === p.brand)) : []),
    [products, p.brand],
  );
  const brands = useMemo(() => brandOptions(products ?? []), [products]);
  const { cart, units, onStep, onUnit } = p;
  const render: ListRenderItem<Product> = useCallback(
    ({ item }) => (
      <View style={{ flex: 1 / columns, padding: columns > 1 ? 6 : 0 }}>
        <ProductCard product={item} line={cart[item.sku_code]} unit={units[item.sku_code] ?? "PACK"} canOrder={canOrder} onUnit={onUnit} onStep={onStep} />
      </View>
    ),
    [cart, units, canOrder, onUnit, onStep, columns],
  );

  const status: HeaderPill =
    p.source === "saved"
      ? { tone: "warning", label: p.offline ? "Offline · saved copy" : "Saved copy", testID: "catalogue-status" }
      : p.offline
        ? { tone: "warning", label: "Offline", testID: "catalogue-status" }
        : { tone: "success", label: "Live", testID: "catalogue-status" };
  const subtitle = p.catalogue?.territory
    ? `Trade prices · ${p.catalogue.territory}`
    : canOrder
      ? "Trade prices, whole packs and cartons"
      : "Trade prices and stock";

  const head = (
    <View style={{ gap: 16, paddingBottom: 12 }}>
      {p.onBack ? (
        <View className="flex-row">
          <Button label="Back" icon="back" variant="secondary" onPress={p.onBack} testID="catalogue-back" />
        </View>
      ) : null}
      <ScreenHeader title={canOrder ? "Order" : "Catalogue"} subtitle={subtitle} subtitleTestID="catalogue-subtitle" pills={[status]} titleTestID="catalogue-title">
        {brands.length > 2 ? (
          <ChoiceButtons options={brands} value={p.brand} onChange={p.onBrand} label="Brand" testIDPrefix="brand" direction="strip" bleed={16} />
        ) : null}
      </ScreenHeader>
      {p.onChooseShop && canOrder ? <ShopRow shop={p.shop ?? null} onChange={p.onChooseShop} /> : null}
      {p.source === "saved" && p.savedAt ? (
        <Banner
          tone="warning"
          title={`Prices and stock as read at ${lagosTime(new Date(p.savedAt).toISOString())}`}
          message="You can still build the order. It is priced and checked when it sends."
          testID="catalogue-saved"
        />
      ) : null}
      {!canOrder && p.catalogue ? (
        <Banner tone="info" title="Your field agent places your orders" message="Tell them what you need; these are today's trade prices." testID="catalogue-read-only" />
      ) : null}
      {p.error && !p.offline && p.error.code !== "NETWORK" ? (
        <Banner tone="danger" title={p.error.message} action={{ label: "Try again", onPress: p.onRefresh }} testID="catalogue-error" />
      ) : null}
    </View>
  );

  const empty = p.catalogue ? (
    <EmptyState title="Nothing to order yet" message="No product is on sale in this tenant." testID="catalogue-empty" />
  ) : p.loading ? (
    <SkeletonList rows={4} />
  ) : (
    <EmptyState
      title={p.offline ? "Unavailable offline" : "The catalogue did not load"}
      message={p.offline ? "Open the catalogue once with a connection; it is then kept on this phone." : "Check the connection and try again."}
      action={p.offline ? undefined : { label: "Try again", onPress: p.onRefresh }}
      testID="catalogue-unavailable"
    />
  );

  return (
    <View className="flex-1 bg-canvas" testID={p.testID ?? "catalogue"}>
      <FlatList
        key={columns}
        data={shown}
        numColumns={columns}
        keyExtractor={(x) => x.sku_code}
        renderItem={render}
        ListHeaderComponent={head}
        ListEmptyComponent={empty}
        contentContainerStyle={{
          padding: 16,
          paddingBottom: 32 + (p.summary.units > 0 ? CART_BAR_HEIGHT + (p.safeBottom ?? 0) : 0),
          gap: columns > 1 ? 0 : 12,
          width: "100%",
          maxWidth: CONTENT_MAX,
          alignSelf: "center",
        }}
        columnWrapperStyle={columns > 1 ? { marginHorizontal: -6 } : undefined}
        initialNumToRender={6}
        windowSize={7}
        testID="catalogue-list"
      />
      {canOrder ? (
        <CartBar units={p.summary.units} bottles={p.summary.bottles} subtotal={p.summary.subtotal} onReview={p.onReview} bottom={p.safeBottom} />
      ) : null}
    </View>
  );
}
