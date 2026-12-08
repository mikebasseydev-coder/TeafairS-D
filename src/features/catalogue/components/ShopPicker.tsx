// The shop the order is for (B7): a row showing the chosen shop, and a sheet
// listing the shops the caller may order for (get_field_order_shops: a field
// rep's beat, or a shop owner's own shops), by name, address and territory.
// Never a phone or an owner. With the keyboard open the sheet rises above it
// and its list shrinks, so "Find a shop" and the matches stay in view (Redmi
// 14C, 2026-12-08).
import { memo, useCallback, useMemo, useState } from "react";
import { FlatList, Pressable, View, useWindowDimensions, type ListRenderItem } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Field, Glyph, IconDisc, Sheet, Text, sheetListHeight, useTheme } from "@/shared/ui";
import type { OrderShop } from "../services/catalogue-reply";

export function ShopRow({ shop, onChange, testID = "order-shop" }: { shop: OrderShop | null; onChange: () => void; testID?: string }) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={onChange}
      accessibilityRole="button"
      accessibilityLabel={shop ? `Ordering for ${shop.name}. Change shop` : "Choose the shop to order for"}
      className={`rounded-lg border ${shop ? "border-hairline bg-surface" : "border-2 border-focus bg-highlight"}`}
      testID={testID}
    >
      <View className="flex-row items-center" style={{ gap: 12, padding: 12, minHeight: 64 }}>
        <IconDisc name="store" tone={shop ? "muted" : "strong"} size={40} />
        <View className="flex-1" style={{ minWidth: 0 }}>
          <Text variant="caption" color="muted">
            {shop ? "Ordering for" : "Which shop?"}
          </Text>
          <Text variant="label" testID={`${testID}-name`}>
            {shop ? shop.name : "Choose a shop"}
          </Text>
          {shop?.address ? (
            <Text variant="caption" color="muted">
              {shop.address}
            </Text>
          ) : null}
        </View>
        <Text variant="label">{shop ? "Change" : "Choose"}</Text>
        <Glyph name="chevron" size={18} color={colors.ink} />
      </View>
    </Pressable>
  );
}

const Option = memo(function Option({ shop, chosen, onPick }: { shop: OrderShop; chosen: boolean; onPick: (s: OrderShop) => void }) {
  return (
    <Pressable
      onPress={() => onPick(shop)}
      accessibilityRole="radio"
      accessibilityState={{ selected: chosen, checked: chosen }}
      aria-checked={chosen}
      className={`rounded-md border ${chosen ? "border-2 border-focus bg-highlight" : "border-hairline bg-surface"}`}
      testID={`shop-option-${shop.id}`}
    >
      <View style={{ padding: 12, minHeight: 56, gap: 2 }}>
        <Text variant="label">
          {shop.name}
        </Text>
        <Text variant="caption" color="muted">
          {[shop.address, shop.territory].filter(Boolean).join(" · ")}
        </Text>
      </View>
    </Pressable>
  );
});

export function ShopPickerSheet(p: {
  visible: boolean;
  shops: OrderShop[] | null;
  chosen: string | null;
  loading: boolean;
  onPick: (s: OrderShop) => void;
  onClose: () => void;
}) {
  const [q, setQ] = useState("");
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const list = useMemo(() => {
    const t = q.trim().toLowerCase();
    const all = p.shops ?? [];
    return t ? all.filter((s) => `${s.name} ${s.address ?? ""}`.toLowerCase().includes(t)) : all;
  }, [p.shops, q]);
  const { chosen, onPick } = p;
  const render: ListRenderItem<OrderShop> = useCallback(
    ({ item }) => <Option shop={item} chosen={item.id === chosen} onPick={onPick} />,
    [chosen, onPick],
  );
  return (
    <Sheet visible={p.visible} onClose={p.onClose} title="Order for which shop?" testID="shop-sheet">
      {(keyboard) => (
        <>
          <Field label="Find a shop" value={q} onChangeText={setQ} placeholder="Name or street" testID="shop-search" />
          <FlatList
            data={list}
            keyExtractor={(s) => s.id}
            renderItem={render}
            style={{ maxHeight: sheetListHeight(height, keyboard, insets.top) }}
            contentContainerStyle={{ gap: 8, paddingBottom: 8 }}
            keyboardShouldPersistTaps="handled"
            ListEmptyComponent={
              <Text variant="caption" color="muted" testID="shop-sheet-empty">
                {p.loading ? "Loading shops…" : p.shops == null ? "Shops are unavailable offline until they have been read once." : "No shop matches."}
              </Text>
            }
          />
        </>
      )}
    </Sheet>
  );
}
