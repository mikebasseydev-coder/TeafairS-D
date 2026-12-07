// A product on the shelf (B7). The picture sits on its neutral card ground at
// the left; the brand, the name and two pills (the size, the stock) beside
// it. Below: the unit (Pack or Carton, the only ways the trade buys), the
// price of one such unit with the price of one under it, and the stepper.
// Read only (a shop owner): both unit prices in words and no stepper.
import { memo, useCallback } from "react";
import { Image, View } from "react-native";
import type { SemanticTone } from "@/shared/tokens";
import { naira } from "@/shared/format";
import { Badge, PillButton, Stepper, Text, initialsOf } from "@/shared/ui";
import { STOCK_WORDS, type Product, type StockStatus } from "../services/catalogue-reply";
import { bottlesOf, lineWords, roomFor, unitPrice, unitSize, MAX_UNITS_PER_LINE, type CartLine, type PackUnit } from "../services/cart";
import { productImage } from "./product-images";

export const THUMB = 88;

const STOCK_TONE: Record<StockStatus, SemanticTone> = { in_stock: "success", low: "warning", out: "danger", unknown: "neutral" };

export type ProductCardProps = {
  product: Product;
  line: CartLine | undefined;
  unit: PackUnit;
  canOrder: boolean;
  onUnit: (sku: string, unit: PackUnit) => void;
  onStep: (p: Product, unit: PackUnit, delta: 1 | -1) => void;
};

export function unitLabel(p: Product, unit: PackUnit): string {
  const size = unitSize(p, unit);
  if (size == null) return "";
  if (unit === "CARTON") return `Carton of ${size}`;
  return size === 1 ? "Single" : `Pack of ${size}`;
}

export function sizePill(p: Product, unit: PackUnit): string | null {
  if (!p.size_label) return null;
  const carton = unitSize(p, "CARTON");
  return unit === "CARTON" && carton ? `Carton · ${p.size_label} × ${carton}` : p.size_label;
}

export function ProductThumb({ product, unit, size = THUMB, testID }: { product: Product; unit: PackUnit; size?: number; testID?: string }) {
  const source = productImage(product.image_key, unit);
  return (
    <View
      className="items-center justify-center overflow-hidden rounded-md border border-hairline bg-canvas"
      style={{ width: size, height: size, flexShrink: 0 }}
      testID={testID}
    >
      {source ? (
        <Image
          source={source}
          style={{ width: size, height: size }}
          resizeMode="contain"
          testID={testID ? `${testID}-img` : undefined}
          accessibilityRole="image"
          accessibilityLabel={unit === "CARTON" ? `${product.product_name}, carton` : product.product_name}
        />
      ) : (
        <Text variant="title" color="muted" accessibilityLabel={product.product_name}>
          {initialsOf(product.brand)}
        </Text>
      )}
    </View>
  );
}

export const ProductCard = memo(function ProductCard({ product: p, line, unit, canOrder, onUnit, onStep }: ProductCardProps) {
  const hasCarton = unitSize(p, "CARTON") != null;
  const shown: PackUnit = unit === "CARTON" && hasCarton ? "CARTON" : "PACK";
  const count = shown === "CARTON" ? (line?.cartons ?? 0) : (line?.packs ?? 0);
  const price = unitPrice(p, shown);
  const bottles = bottlesOf(p, line);
  const full = roomFor(p, line, shown) < 1 || count >= MAX_UNITS_PER_LINE;
  const pill = sizePill(p, shown);
  const sku = p.sku_code;
  const step = useCallback((d: 1 | -1) => onStep(p, shown, d), [onStep, p, shown]);
  const toPack = useCallback(() => onUnit(sku, "PACK"), [onUnit, sku]);
  const toCarton = useCallback(() => onUnit(sku, "CARTON"), [onUnit, sku]);
  return (
    <View className="rounded-lg border border-hairline bg-surface" style={{ padding: 12, gap: 12 }} testID={`product-${sku}`}>
      <View className="flex-row" style={{ gap: 12 }}>
        <ProductThumb product={p} unit={shown} testID={`product-${sku}-thumb`} />
        <View className="flex-1" style={{ gap: 4, minWidth: 0 }}>
          <Text variant="caption" color="muted">
            {p.brand}
          </Text>
          <Text variant="heading" testID={`product-${sku}-name`}>
            {p.product_name}
          </Text>
          <View className="flex-row flex-wrap" style={{ gap: 6 }}>
            {pill ? <Badge tone="neutral" label={pill} testID={`product-${sku}-size`} /> : null}
            <Badge tone={STOCK_TONE[p.stock.status]} label={stockWords(p)} testID={`product-${sku}-stock`} />
          </View>
        </View>
      </View>

      {canOrder ? (
        <>
          {hasCarton ? (
            <View className="flex-row flex-wrap" style={{ gap: 8 }} accessibilityRole="radiogroup" accessibilityLabel={`Buy ${p.product_name} by`}>
              <PillButton label={unitLabel(p, "PACK")} selected={shown === "PACK"} onPress={toPack} testID={`product-${sku}-unit-pack`} />
              <PillButton label={unitLabel(p, "CARTON")} selected={shown === "CARTON"} onPress={toCarton} testID={`product-${sku}-unit-carton`} />
            </View>
          ) : null}
          <View className="flex-row items-center" style={{ gap: 12 }}>
            <View className="flex-1" style={{ minWidth: 0 }}>
              <Text variant="title" tabular testID={`product-${sku}-price`}>
                {price == null ? "—" : naira(price)}
              </Text>
              <Text variant="caption" color="muted">
                {`${unitLabel(p, shown).toLowerCase()} · ${naira(p.unit_price)} each`}
              </Text>
            </View>
            <Stepper
              value={count}
              onStep={step}
              atMax={full}
              unitWord={shown === "CARTON" ? "carton" : "pack"}
              itemWord={p.product_name}
              testID={`product-${sku}-stepper`}
            />
          </View>
          {bottles > 0 ? (
            <Text variant="caption" testID={`product-${sku}-in-cart`}>
              {`In cart: ${lineWords(line!)} · ${bottles} units`}
            </Text>
          ) : null}
        </>
      ) : (
        <View style={{ gap: 2 }} testID={`product-${sku}-prices`}>
          <Text variant="label" tabular>
            {`${unitLabel(p, "PACK")}: ${naira(unitPrice(p, "PACK") ?? 0)}`}
          </Text>
          {hasCarton ? (
            <Text variant="label" tabular>
              {`${unitLabel(p, "CARTON")}: ${naira(unitPrice(p, "CARTON") ?? 0)}`}
            </Text>
          ) : null}
          <Text variant="caption" color="muted">{`${naira(p.unit_price)} each, trade price`}</Text>
        </View>
      )}
    </View>
  );
});

function stockWords(p: Product): string {
  if (p.stock.status === "unknown" || p.stock.available == null) return STOCK_WORDS[p.stock.status];
  if (p.stock.status === "out") return STOCK_WORDS.out;
  return `${STOCK_WORDS[p.stock.status]} · ${p.stock.available}`;
}
