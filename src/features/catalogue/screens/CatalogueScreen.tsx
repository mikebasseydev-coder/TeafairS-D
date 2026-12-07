// The live catalogue (B7): the shelf read live (and the saved copy when
// offline), the cart in the tenant's store, and the shop sheet for field
// reps. A shop owner gets the same shelf read only.
import { useCallback, useMemo, useState } from "react";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ShopPickerSheet } from "../components/ShopPicker";
import { useCatalogue } from "../hooks/use-catalogue";
import type { OrderShop } from "../services/catalogue-reply";
import { summarise } from "../services/cart";
import { useCartStore } from "../store/cart-store";
import { ALL_BRANDS, CatalogueView } from "./CatalogueView";

export function CatalogueScreen({ onReview, onBack, testID }: { onReview: () => void; onBack?: () => void; testID?: string }) {
  const insets = useSafeAreaInsets();
  const d = useCatalogue();
  const cart = useCartStore((s) => s.cart);
  const units = useCartStore((s) => s.units);
  const shop = useCartStore((s) => s.shop);
  const stepLine = useCartStore((s) => s.stepLine);
  const setUnit = useCartStore((s) => s.setUnit);
  const setShop = useCartStore((s) => s.setShop);
  const [brand, setBrand] = useState(ALL_BRANDS);
  const [picking, setPicking] = useState(false);
  const summary = useMemo(() => summarise(cart, d.catalogue?.products ?? []), [cart, d.catalogue]);
  const pick = useCallback(
    (s: OrderShop) => {
      setShop(s);
      setPicking(false);
    },
    [setShop],
  );
  const open = useCallback(() => setPicking(true), []);
  const close = useCallback(() => setPicking(false), []);
  return (
    <View className="flex-1">
      <CatalogueView
        catalogue={d.catalogue}
        source={d.source}
        savedAt={d.savedAt}
        loading={d.loading}
        offline={d.offline}
        error={d.error}
        onRefresh={d.refresh}
        cart={cart}
        units={units}
        summary={summary}
        brand={brand}
        onBrand={setBrand}
        onStep={stepLine}
        onUnit={setUnit}
        onReview={onReview}
        shop={shop}
        onChooseShop={d.orders ? open : undefined}
        onBack={onBack}
        safeBottom={insets.bottom}
        testID={testID}
      />
      {d.orders ? <ShopPickerSheet visible={picking} shops={d.shops} chosen={shop?.id ?? null} loading={d.shopsLoading} onPick={pick} onClose={close} /> : null}
    </View>
  );
}
