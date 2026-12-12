// The live Orders tab of the STOCKIST (B8b). Read live through
// get_stockist_orders (never cached: an order's stage and code state change
// by the minute). Confirm, refuse and dispatch go to the offline queue,
// chained per order. The delivery code and a new code are online only, each
// with a fresh key; a typed code lives in this screen's memory only and is
// cleared once tried. "Call shop" (Addition 1) asks the database for the
// shop's number only when tapped, hands it to the dialler, and keeps nothing.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Linking } from "react-native";
import { useClaims } from "@/features/auth";
import { useLiveRead } from "@/shared/network/live-read";
import { selectEntries, useQueueStore } from "@/shared/network/queue/queue-store";
import type { QueueStatus } from "@/shared/network/queue/queue-tone";
import { useNow } from "@/shared/ui";
import { reasonRefusal, stockistRefusal, telHref, type TradeOrder } from "../services/stockist-reply";
import {
  confirmOrder,
  confirmTradeDelivery,
  dispatchTradeOrder,
  fetchDeliveryContact,
  readStockistOrders,
  refuseOrder,
  sendNewCode,
  tradeGroup,
} from "../services/stockist-service";
import { StockistOrdersView, type OrderBusy, type OrderNote } from "./StockistOrdersView";

const OPS = new Set(["confirm_trade_order", "refuse_trade_order", "trade-order-dispatch"]);

export function StockistOrdersScreen({ testID }: { testID?: string }) {
  const { activeTenantId } = useClaims();
  const now = useNow(15_000);
  const live = useLiveRead(activeTenantId ? `stockist-orders:${activeTenantId}` : null, readStockistOrders);
  const entries = useQueueStore(selectEntries);
  const [codes, setCodes] = useState<Record<string, string>>({});
  const [tracking, setTracking] = useState<Record<string, string>>({});
  const [refusing, setRefusing] = useState<Record<string, string | undefined>>({});
  const [busy, setBusy] = useState<Record<string, OrderBusy>>({});
  const [notes, setNotes] = useState<Record<string, OrderNote | undefined>>({});

  // the newest queued write of each order shows on its card instead of its buttons
  const mine = useMemo(() => entries.filter((e) => OPS.has(e.operation)), [entries]);
  const queued = useMemo(() => {
    const out: Record<string, QueueStatus> = {};
    for (const e of mine) {
      const id = e.group?.startsWith("trade:") ? e.group.slice("trade:".length) : null;
      if (id && e.group === tradeGroup(id)) out[id] = e.status;
    }
    return out;
  }, [mine]);

  // a write landed: read again, so the order moves to its next stage
  const landed = mine.filter((e) => e.status === "DONE").length;
  const refresh = live.refresh;
  const seen = useRef(landed);
  useEffect(() => {
    if (landed > seen.current) refresh();
    seen.current = landed;
  }, [landed, refresh]);

  const note = (id: string, n: OrderNote | undefined) => setNotes((s) => ({ ...s, [id]: n }));
  const ref = (o: TradeOrder) => ({ id: o.order_id, reference: o.reference });
  const queuedWords = "It sends now, or when this phone is back online.";

  const onConfirmOrder = useCallback((o: TradeOrder) => {
    try {
      confirmOrder(ref(o));
      note(o.order_id, { tone: "info", words: `Confirm queued. ${queuedWords}` });
    } catch (e) {
      note(o.order_id, { tone: "danger", words: e instanceof Error ? e.message : "This could not be queued." });
    }
  }, []);

  const onRefuse = useCallback(
    (o: TradeOrder) => {
      const reason = refusing[o.order_id] ?? "";
      const why = reasonRefusal(reason);
      if (why) return note(o.order_id, { tone: "danger", words: why });
      try {
        refuseOrder(ref(o), reason);
        setRefusing((s) => ({ ...s, [o.order_id]: undefined }));
        note(o.order_id, { tone: "info", words: `Refusal queued. ${queuedWords}` });
      } catch (e) {
        note(o.order_id, { tone: "danger", words: e instanceof Error ? e.message : "This could not be queued." });
      }
    },
    [refusing],
  );

  const onDispatch = useCallback(
    (o: TradeOrder) => {
      try {
        dispatchTradeOrder(ref(o), tracking[o.order_id]);
        note(o.order_id, { tone: "info", words: `Dispatch queued: the owner's code goes by email once it lands. ${queuedWords}` });
      } catch (e) {
        note(o.order_id, { tone: "danger", words: e instanceof Error ? e.message : "This dispatch could not be queued." });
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
        note(o.order_id, undefined);
        live.refresh();
      } else {
        note(o.order_id, { tone: "danger", words: stockistRefusal(r.error) });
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
        o.order_id,
        !r.ok
          ? { tone: "danger", words: stockistRefusal(r.error) }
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
    if (!r.ok) return note(o.order_id, { tone: "danger", words: stockistRefusal(r.error) });
    if (!r.data.contact_phone) return note(o.order_id, { tone: "info", words: "This shop has no phone number on file." });
    note(o.order_id, undefined);
    // handed to the dialler, never shown or kept here
    try {
      await Linking.openURL(telHref(r.data.contact_phone));
    } catch {
      note(o.order_id, { tone: "danger", words: "This phone could not open the dialler." });
    }
  }, []);

  return (
    <StockistOrdersView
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
      notes={notes}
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
