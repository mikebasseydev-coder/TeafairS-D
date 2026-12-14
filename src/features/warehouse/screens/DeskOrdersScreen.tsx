// The live Orders tab of a fulfilment desk (B8b, B8c). Read live through
// get_stockist_orders or get_warehouse_orders (never cached: an order's stage and code state change
// by the minute). Confirm, refuse and dispatch go to the offline queue,
// chained per order. The delivery code and a new code are online only, each
// with a fresh key; a typed code lives in this screen's memory only and is
// cleared once tried. "Call shop" (Addition 1) asks the database for the
// shop's number only when tapped, hands it to the dialler, and keeps nothing.
// A note belongs to the stage it was written at and goes once the order moves.
import { useFocusEffect } from "expo-router";
import { useCallback, useMemo, useState } from "react";
import { Linking } from "react-native";
import { useClaims } from "@/features/auth";
import { useLiveRead } from "@/shared/network/live-read";
import { useRealtimeNudge } from "@/shared/network/use-realtime";
import { useNow } from "@/shared/ui";
import { queuedByOrder, useTradeEntries, useTradeLanded } from "../hooks/use-trade-landed";
import { currentNotes, type Desk, reasonRefusal, deskRefusal, telHref, type TradeOrder, type TradeStage } from "../services/desk-reply";
import {
  confirmOrder,
  confirmTradeDelivery,
  dispatchTradeOrder,
  fetchDeliveryContact,
  readDeskOrders,
  refuseOrder,
  sendNewCode,
} from "../services/desk-service";
import { DeskOrdersView, type OrderBusy, type OrderNote } from "./DeskOrdersView";

export function DeskOrdersScreen({ desk, testID }: { desk: Desk; testID?: string }) {
  const { activeTenantId } = useClaims();
  const now = useNow(15_000);
  const read = useCallback(() => readDeskOrders(desk), [desk]);
  const live = useLiveRead(activeTenantId ? `${desk}-orders:${activeTenantId}` : null, read);
  const mine = useTradeEntries();
  const [codes, setCodes] = useState<Record<string, string>>({});
  const [tracking, setTracking] = useState<Record<string, string>>({});
  const [refusing, setRefusing] = useState<Record<string, string | undefined>>({});
  const [busy, setBusy] = useState<Record<string, OrderBusy>>({});
  const [notes, setNotes] = useState<Record<string, (OrderNote & { stage: TradeStage }) | undefined>>({});

  // the newest queued write of each order shows on its card instead of its buttons
  const queued = useMemo(() => queuedByOrder(mine), [mine]);
  // a write landed: read again, so the order moves to its next stage
  useTradeLanded(mine, live.refresh);
  // B8d: a release or a clearance arrives without a pull
  useRealtimeNudge({ table: "trade_live_signals", tenantId: activeTenantId ?? null }, live.refresh);
  // B8c: back on the tab, read again (Finance may have cleared a transfer meanwhile)
  const refresh = live.refresh;
  useFocusEffect(
    useCallback(() => {
      refresh();
    }, [refresh]),
  );
  const shown = useMemo(() => currentNotes(notes, live.view), [notes, live.view]);

  const note = (o: TradeOrder, n: OrderNote | undefined) => setNotes((s) => ({ ...s, [o.order_id]: n ? { ...n, stage: o.status } : undefined }));
  const ref = (o: TradeOrder) => ({ id: o.order_id, reference: o.reference });
  const queuedWords = "It sends now, or when this phone is back online.";

  const onConfirmOrder = useCallback((o: TradeOrder) => {
    try {
      confirmOrder(ref(o));
      note(o, { tone: "info", words: `Confirm queued. ${queuedWords}` });
    } catch (e) {
      note(o, { tone: "danger", words: e instanceof Error ? e.message : "This could not be queued." });
    }
  }, []);

  const onRefuse = useCallback(
    (o: TradeOrder) => {
      const reason = refusing[o.order_id] ?? "";
      const why = reasonRefusal(reason);
      if (why) return note(o, { tone: "danger", words: why });
      try {
        refuseOrder(ref(o), reason);
        setRefusing((s) => ({ ...s, [o.order_id]: undefined }));
        note(o, { tone: "info", words: `Refusal queued. ${queuedWords}` });
      } catch (e) {
        note(o, { tone: "danger", words: e instanceof Error ? e.message : "This could not be queued." });
      }
    },
    [refusing],
  );

  const onDispatch = useCallback(
    (o: TradeOrder) => {
      try {
        dispatchTradeOrder(ref(o), tracking[o.order_id]);
        note(o, { tone: "info", words: `Dispatch queued: the owner's code goes by email once it lands. ${queuedWords}` });
      } catch (e) {
        note(o, { tone: "danger", words: e instanceof Error ? e.message : "This dispatch could not be queued." });
      }
    },
    [tracking],
  );

  const onConfirmDelivery = useCallback(
    async (o: TradeOrder) => {
      const code = codes[o.order_id] ?? "";
      setBusy((s) => ({ ...s, [o.order_id]: "confirm" }));
      const r = await confirmTradeDelivery(o.order_id, code);
      setBusy((s) => ({ ...s, [o.order_id]: undefined }));
      // the code is never kept: a wrong one is typed again, as a new request
      setCodes((s) => ({ ...s, [o.order_id]: "" }));
      if (r.ok) {
        note(o, undefined);
        live.refresh();
      } else {
        note(o, { tone: "danger", words: deskRefusal(r.error) });
        if (r.error.code === "LOCKED") live.refresh();
      }
    },
    [codes, live],
  );

  const onSendCode = useCallback(
    async (o: TradeOrder) => {
      setBusy((s) => ({ ...s, [o.order_id]: "resend" }));
      const r = await sendNewCode(o.order_id);
      setBusy((s) => ({ ...s, [o.order_id]: undefined }));
      const d = r.ok ? (r.data as { delivery_code_sent?: boolean; destination?: string } | null) : null;
      note(
        o,
        !r.ok
          ? { tone: "danger", words: deskRefusal(r.error) }
          : d?.delivery_code_sent
            ? { tone: "success", words: `A new code went to ${d.destination ?? "the owner's email"}. The old one no longer works.` }
            : { tone: "info", words: "A new code is ready, but the email failed. Try again shortly." },
      );
      live.refresh();
    },
    [live],
  );

  const onCallShop = useCallback(async (o: TradeOrder) => {
    setBusy((s) => ({ ...s, [o.order_id]: "call" }));
    const r = await fetchDeliveryContact(o.order_id);
    setBusy((s) => ({ ...s, [o.order_id]: undefined }));
    if (!r.ok) return note(o, { tone: "danger", words: deskRefusal(r.error) });
    if (!r.data.contact_phone) return note(o, { tone: "info", words: "This shop has no phone number on file." });
    note(o, undefined);
    // handed to the dialler, never shown or kept here
    try {
      await Linking.openURL(telHref(r.data.contact_phone));
    } catch {
      note(o, { tone: "danger", words: "This phone could not open the dialler." });
    }
  }, []);

  return (
    <DeskOrdersView
      desk={desk}
      view={live.view}
      error={live.error}
      loading={live.loading}
      offline={live.offline}
      now={now}
      queued={queued}
      codes={codes}
      tracking={tracking}
      refusing={refusing}
      busy={busy}
      notes={shown}
      onCode={(id, c) => setCodes((s) => ({ ...s, [id]: c }))}
      onTracking={(id, t) => setTracking((s) => ({ ...s, [id]: t }))}
      onConfirmOrder={onConfirmOrder}
      onStartRefuse={(o) => setRefusing((s) => ({ ...s, [o.order_id]: "" }))}
      onRefuseReason={(id, r) => setRefusing((s) => ({ ...s, [id]: r }))}
      onCancelRefuse={(o) => setRefusing((s) => ({ ...s, [o.order_id]: undefined }))}
      onRefuse={onRefuse}
      onDispatch={onDispatch}
      onConfirmDelivery={(o) => void onConfirmDelivery(o)}
      onSendCode={(o) => void onSendCode(o)}
      onCallShop={(o) => void onCallShop(o)}
      onRefresh={live.refresh}
      testID={testID}
    />
  );
}
