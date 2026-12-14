// The live Pickups tab (B9): the shop owner's pickup counter and stock
// credit. Read live through get_shop_pickups, again on every focus and after
// each write; every write is online only, a fresh key per try.
import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { useClaims } from "@/features/auth";
import { naira } from "@/shared/format";
import { useLiveRead } from "@/shared/network/live-read";
import { REALTIME_FALLBACK_POLL_MS } from "@/shared/network/use-realtime";
import { pickupRefusal, type RedeemableOrder, type ShopPickup } from "../services/pickup-reply";
import { applyCredit, confirmHandover, putOnCounter, readPickups, sendNewPickupCode } from "../services/pickup-service";
import { PickupsView, type PickupBusy, type PickupNote } from "./PickupsView";

export function PickupsScreen({ testID }: { testID?: string }) {
  const { activeTenantId } = useClaims();
  const live = useLiveRead(activeTenantId ? `shop-pickups:${activeTenantId}` : null, readPickups, REALTIME_FALLBACK_POLL_MS);
  const [codes, setCodes] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<Record<string, PickupBusy | undefined>>({});
  const [notes, setNotes] = useState<Record<string, PickupNote | undefined>>({});
  const refresh = live.refresh;
  useFocusEffect(
    useCallback(() => {
      refresh();
    }, [refresh]),
  );

  const run = useCallback(
    async (id: string, kind: PickupBusy, work: () => Promise<{ ok: boolean; error?: Parameters<typeof pickupRefusal>[0] }>, done: string) => {
      setBusy((s) => ({ ...s, [id]: kind }));
      setNotes((s) => ({ ...s, [id]: undefined }));
      const r = await work();
      setBusy((s) => ({ ...s, [id]: undefined }));
      setNotes((s) => ({ ...s, [id]: r.ok ? { tone: "success", words: done } : { tone: "danger", words: pickupRefusal(r.error!) } }));
      refresh();
      return r.ok;
    },
    [refresh],
  );

  const onReady = (o: ShopPickup) =>
    void run(o.order_id, "ready", () => putOnCounter(o.order_id), "On the counter: the collector's code is on its way to their email.");
  const onResend = (o: ShopPickup) => void run(o.order_id, "resend", () => sendNewPickupCode(o.order_id), "A new code is on its way; the old one no longer works.");
  const onConfirm = async (o: ShopPickup) => {
    const ok = await run(o.order_id, "confirm", () => confirmHandover(o.order_id, codes[o.order_id] ?? ""), "Handed over. Your stock credit is added.");
    if (ok) setCodes((s) => ({ ...s, [o.order_id]: "" }));
  };
  const onUseCredit = (o: RedeemableOrder) =>
    void run(o.order_id, "credit", () => applyCredit(o.order_id), `Credit applied to ${o.reference} (${naira(o.total_amount)}).`);

  return (
    <PickupsView
      view={live.view}
      error={live.error}
      loading={live.loading}
      offline={live.offline}
      codes={codes}
      busy={busy}
      notes={notes}
      onCode={(id, s) => setCodes((x) => ({ ...x, [id]: s }))}
      onReady={onReady}
      onConfirm={(o) => void onConfirm(o)}
      onResend={onResend}
      onUseCredit={onUseCredit}
      onRefresh={refresh}
      testID={testID}
    />
  );
}
