// The catalogue samples (teafair://gallery -> Catalogue previews): the field
// rep's shelf and cart on made-up stock, the saved copy offline, the shop
// owner ordering for their own shop, the cart with each way to pay, and
// Monvelo's consent step for a shop not yet onboarded (2026-12-08). Nothing is read
// or sent. Monvelo's panel is composed by the route (A6 §15).
import { useCallback, useMemo, useState, type ReactElement } from "react";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { networkError } from "@/shared/network/errors";
import { ChoiceButtons } from "@/shared/ui";
import { catalogueFixture, PR_100, PR_200, SHOPS } from "../fixtures";
import type { Product } from "../services/catalogue-reply";
import { step, summarise, type Cart, type PackUnit } from "../services/cart";
import type { Settlement } from "../services/catalogue-service";
import { brandAmounts, type MonveloPanelArgs } from "./CartScreen";
import { CartView, type MonveloChoice } from "./CartView";
import { ALL_BRANDS, CatalogueView } from "./CatalogueView";

const STATES = [
  { key: "shelf", label: "Order", dot: "success" },
  { key: "cart", label: "Cart", dot: "success" },
  { key: "saved", label: "Offline copy", dot: "warning" },
  { key: "owner", label: "Shop owner", dot: "info" },
  { key: "consent", label: "Monvelo consent", dot: "info" },
  { key: "unavailable", label: "Never read", dot: "neutral" },
  { key: "queued", label: "Queued", dot: "success" },
] as const;
export type CatalogueSampleState = (typeof STATES)[number]["key"];

const START: Cart = { [PR_200.sku_code]: { packs: 0, cartons: 2 }, [PR_100.sku_code]: { packs: 1, cartons: 0 } };
const noop = () => {};

/** `consent`: the panel shows a shop not yet onboarded. */
export function CataloguePreviewScreen({ monvelo }: { monvelo: (a: MonveloPanelArgs, consent: boolean) => ReactElement | null }) {
  const [state, setState] = useState<CatalogueSampleState>("shelf");
  const [cart, setCart] = useState<Cart>(START);
  const [units, setUnits] = useState<Record<string, PackUnit>>({ [PR_200.sku_code]: "CARTON" });
  const [brand, setBrand] = useState(ALL_BRANDS);
  const [settlement, setSettlement] = useState<Settlement>("CASH_ON_DELIVERY");
  const [mv, setMv] = useState<MonveloChoice>({ state: "unknown" });
  const [savedAt] = useState(() => Date.now() - 42 * 60_000);
  const insets = useSafeAreaInsets();
  const owner = state === "owner";
  const consent = state === "consent";
  const catalogue = state === "unavailable" ? null : catalogueFixture({ canOrder: true, territory: "Ojodu-Berger" });
  const pick = useCallback((s: CatalogueSampleState) => {
    setState(s);
    if (s === "consent") setSettlement("MONVELO");
  }, []);
  const summary = useMemo(() => summarise(cart, catalogue?.products ?? []), [cart, catalogue]);
  const amounts = useMemo(() => brandAmounts(summary.rows), [summary.rows]);
  const onStep = useCallback((p: Product, unit: PackUnit, d: 1 | -1) => setCart((c) => step(c, p, unit, d)), []);
  const onUnit = useCallback((sku: string, unit: PackUnit) => setUnits((u) => ({ ...u, [sku]: unit })), []);

  return (
    <View className="flex-1 bg-canvas" testID="catalogue-preview">
      <View className="border-b border-hairline bg-surface" style={{ paddingTop: insets.top + 8, paddingHorizontal: 12, paddingBottom: 12, gap: 8 }}>
        <ChoiceButtons options={STATES} value={state} onChange={pick} label="State" testIDPrefix="state" direction="strip" bleed={12} />
      </View>
      {state === "cart" || state === "queued" || consent ? (
        <CartView
          summary={summary}
          shop={SHOPS[0]}
          onChooseShop={noop}
          settlement={settlement}
          onSettlement={setSettlement}
          monvelo={mv}
          monveloPanel={monvelo({ shopId: SHOPS[0].id, amounts, chosen: settlement === "MONVELO", onState: setMv }, consent)}
          onStep={onStep}
          onRemove={(sku) => setCart((c) => {
            const { [sku]: _gone, ...rest } = c;
            return rest;
          })}
          onSubmit={() => setState("queued")}
          queued={state === "queued" ? { shop: SHOPS[0].name, total: summary.subtotal || 111000, monvelo: settlement === "MONVELO", status: "PENDING" } : null}
          onDone={() => setState("shelf")}
          onBack={() => setState("shelf")}
          offline={false}
          safeBottom={insets.bottom}
        />
      ) : (
        <CatalogueView
          catalogue={catalogue}
          source={state === "saved" ? "saved" : catalogue ? "live" : null}
          savedAt={state === "saved" ? savedAt : null}
          loading={false}
          offline={state === "saved" || state === "unavailable"}
          error={state === "unavailable" ? networkError("The device is offline") : null}
          onRefresh={noop}
          cart={cart}
          units={units}
          summary={summary}
          brand={brand}
          onBrand={setBrand}
          onStep={onStep}
          onUnit={onUnit}
          onReview={() => setState("cart")}
          shop={SHOPS[0]}
          onChooseShop={noop}
          onBack={owner ? noop : undefined}
          safeBottom={insets.bottom}
        />
      )}
    </View>
  );
}
