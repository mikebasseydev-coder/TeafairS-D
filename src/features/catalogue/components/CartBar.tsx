// The live cart bar (B7): pinned above the bottom inset while the cart holds
// anything. Items and units on the left, the subtotal, and "Review cart" on
// the right; the whole bar is one 56 dp button.
import { Pressable, View } from "react-native";
import { naira } from "@/shared/format";
import { Glyph, Text, useTheme } from "@/shared/ui";

export const CART_BAR_HEIGHT = 64;

export function CartBar({ units, bottles, subtotal, onReview, bottom = 0 }: { units: number; bottles: number; subtotal: number; onReview: () => void; bottom?: number }) {
  const { colors } = useTheme();
  if (units === 0) return null;
  const items = `${units} item${units === 1 ? "" : "s"} · ${bottles} unit${bottles === 1 ? "" : "s"}`;
  return (
    <View pointerEvents="box-none" style={{ position: "absolute", left: 0, right: 0, bottom: 0, paddingHorizontal: 16, paddingBottom: Math.max(12, bottom) }}>
      <Pressable
        onPress={onReview}
        accessibilityRole="button"
        accessibilityLabel={`Review cart: ${items}, ${naira(subtotal)}`}
        className="rounded-lg bg-action-strong"
        style={{ width: "100%", maxWidth: 720, alignSelf: "center" }}
        testID="cart-bar"
      >
        <View className="flex-row items-center" style={{ minHeight: CART_BAR_HEIGHT - 8, paddingHorizontal: 16, paddingVertical: 8, gap: 12 }}>
          <Glyph name="cart" size={22} color={colors["on-action-strong"]} />
          <View className="flex-1" style={{ minWidth: 0 }}>
            <Text variant="caption" color="on-action-strong" testID="cart-bar-items">
              {items}
            </Text>
            <Text variant="heading" color="on-action-strong" tabular testID="cart-bar-total">
              {naira(subtotal)}
            </Text>
          </View>
          <Text variant="label" color="on-action-strong">
            Review cart
          </Text>
          <Glyph name="arrow" size={20} color={colors["on-action-strong"]} />
        </View>
      </Pressable>
    </View>
  );
}
