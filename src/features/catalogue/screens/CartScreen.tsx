// The live cart review (B7). Placing the order queues place_trade_order with
// a key made now (Spec B §8), so it is placed once, whenever the phone has a
// signal. Monvelo's panel and its queued request are the route's to compose
// (A6 §15: this feature never imports Monvelo): the route hands in the panel
// and, after the order is queued, queues the request behind it.
import { useCallback, useEffect, useMemo, useState, type ReactElement } from "react";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ShopPickerSheet } from "../components/ShopPicker";
import { useCatalogue } from "../hooks/use-catalogue";
import { allowedSettlement, type OrderShop } from "../services/catalogue-reply";
import { orderLines, summarise } from "../services/cart";
import { queueOrder, type Settlement } from "../services/catalogue-service";
import { naira } from "@/shared/format";
import { useQueueStore } from "@/shared/network/queue/queue-store";
import type { QueueStatus } from "@/shared/network/queue/queue-tone";
import { Banner } from "@/shared/ui";
import { useCartStore } from "../store/cart-store";
import { CartView, type MonveloChoice } from "./CartView";

export type MonveloPanelArgs = {
  shopId: string | null;
  /** The cart's amount per brand, at the trade price. */
  amounts: Readonly<Record<string, number>>;
  chosen: boolean;
  onState: (s: MonveloChoice) => void;
};

export type CartScreenProps = {
  onBack: () => void;
  /** Field reps' Monvelo panel (null: no Monvelo for this role). */
  monveloPanel?: (a: MonveloPanelArgs) => ReactElement | null;
  /** Called once the order is queued; returns whether a Monvelo request was queued behind it. */
  afterQueued?: (orderKey: string, settlement: Settlement, shopName: string) => boolean;
};

export function brandAmounts(rows: { product: { brand: string }; total: number }[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const r of rows) out[r.product.brand] = Math.round(((out[r.product.brand] ?? 0) + r.total) * 100) / 100;
  return out;
}

export function CartScreen({ onBack, monveloPanel, afterQueued }: CartScreenProps) {
  const insets = useSafeAreaInsets();
  const d = useCatalogue();
  const cart = useCartStore((s) => s.cart);
  const shop = useCartStore((s) => s.shop);
  const settlement = useCartStore((s) => s.settlement);
  const stepLine = useCartStore((s) => s.stepLine);
  const remove = useCartStore((s) => s.remove);
  const setShop = useCartStore((s) => s.setShop);
  const setSettlement = useCartStore((s) => s.setSettlement);
  const clearOrder = useCartStore((s) => s.clearOrder);
  const [picking, setPicking] = useState(false);
  const [monvelo, setMonvelo] = useState<MonveloChoice>({ state: "unknown" });
  const [queued, setQueued] = useState<{ key: string; shop: string; total: number; monvelo: boolean } | null>(null);
  // the order's own entry, live (Redmi 2026-12-10: the screen said "in the
  // queue" long after it had sent); a pruned entry was sent
  const status = useQueueStore((s): QueueStatus | null => (queued ? (s.entries.find((e) => e.id === queued.key)?.status ?? "DONE") : null));
  const [note, setNote] = useState<string | null>(null);

  // B8c: offer only what the server allows here; a stale choice moves to the first allowed way
  const allowed = d.catalogue?.settlements ?? null;
  useEffect(() => {
    const next = allowedSettlement(settlement, allowed);
    if (next !== settlement) setSettlement(next);
  }, [allowed, settlement, setSettlement]);

  const summary = useMemo(() => summarise(cart, d.catalogue?.products ?? []), [cart, d.catalogue]);
  const amounts = useMemo(() => brandAmounts(summary.rows), [summary.rows]);
  const pick = useCallback(
    (s: OrderShop) => {
      setShop(s);
      setPicking(false);
    },
    [setShop],
  );

  const submit = useCallback(() => {
    if (!shop || !summary.rows.length) return;
    try {
      const key = queueOrder({ shop, lines: orderLines(summary), settlement, namesTerritory: d.namesTerritory, totalWords: naira(summary.subtotal) });
      const mv = settlement === "MONVELO" && afterQueued ? afterQueued(key, settlement, shop.name) : false;
      setQueued({ key, shop: shop.name, total: summary.subtotal, monvelo: mv });
      setNote(null);
      clearOrder();
    } catch (e) {
      setNote(e instanceof Error ? e.message : "The order could not be queued.");
    }
  }, [shop, summary, settlement, d.namesTerritory, afterQueued, clearOrder]);

  const panel = monveloPanel ? monveloPanel({ shopId: shop?.id ?? null, amounts, chosen: settlement === "MONVELO", onState: setMonvelo }) : null;

  return (
    <View className="flex-1">
      {note ? <Banner tone="danger" title={note} testID="cart-note" /> : null}
      <CartView
        summary={summary}
        shop={shop}
        onChooseShop={() => setPicking(true)}
        settlement={settlement}
        onSettlement={setSettlement}
        settlements={allowed}
        monvelo={monveloPanel ? monvelo : { state: "unavailable", reason: "Monvelo is not offered here" }}
        monveloPanel={panel}
        onStep={stepLine}
        onRemove={remove}
        onSubmit={submit}
        queued={queued && status ? { shop: queued.shop, total: queued.total, monvelo: queued.monvelo, status } : null}
        onDone={() => {
          setQueued(null);
          onBack();
        }}
        onBack={onBack}
        offline={d.offline}
        safeBottom={insets.bottom}
      />
      <ShopPickerSheet visible={picking} shops={d.shops} chosen={shop?.id ?? null} loading={d.shopsLoading} onPick={pick} onClose={() => setPicking(false)} />
    </View>
  );
}
