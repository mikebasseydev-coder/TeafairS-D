// The live Deliveries screen (B5b). Read live through get_fulfilment_queue
// (never cached: a delivery's lock and code state change by the minute).
// Dispatch goes to the offline queue; confirming with a code and resending
// it are online only, each with a fresh key. A typed code lives in this
// screen's memory only and is cleared once tried.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useClaims } from "@/features/auth";
import { useLiveRead } from "@/shared/network/live-read";
import { selectEntries, useQueueStore } from "@/shared/network/queue/queue-store";
import type { QueueStatus } from "@/shared/network/queue/queue-tone";
import { useNow } from "@/shared/ui";
import { refusalWords, type OutForDelivery, type ToDispatch } from "../services/fulfilment-reply";
import { confirmDelivery, dispatchGroup, dispatchOrder, readFulfilmentQueue, resendCode } from "../services/fulfilment-service";
import { DeliveriesView, type DeliveriesSection, type OrderNote } from "./DeliveriesView";

export function DeliveriesScreen({ section = "all", onBack }: { section?: DeliveriesSection; onBack?: () => void }) {
  const { activeTenantId } = useClaims();
  const insets = useSafeAreaInsets();
  const now = useNow(15_000);
  const live = useLiveRead(activeTenantId ? `fulfilment:${activeTenantId}` : null, readFulfilmentQueue);
  const entries = useQueueStore(selectEntries);
  const [codes, setCodes] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<Record<string, "confirm" | "resend" | undefined>>({});
  const [notes, setNotes] = useState<Record<string, OrderNote | undefined>>({});
  const [delivered, setDelivered] = useState<string[]>([]);

  // a dispatch in this phone's queue shows on its order instead of the button;
  // one that landed shows "Sent" until the next read moves the order on
  const dispatches = useMemo(() => entries.filter((e) => e.operation === "order-dispatch"), [entries]);
  const queued = useMemo(() => {
    const out: Record<string, QueueStatus> = {};
    for (const e of dispatches) {
      const id = e.group?.startsWith("dispatch:") ? e.group.slice("dispatch:".length) : null;
      if (id && e.group === dispatchGroup(id)) out[id] = e.status;
    }
    return out;
  }, [dispatches]);

  // a dispatch landed: read again, so the order moves to Out for delivery
  const landed = dispatches.filter((e) => e.status === "DONE").length;
  const refresh = live.refresh;
  const seenLanded = useRef(landed);
  useEffect(() => {
    if (landed > seenLanded.current) refresh();
    seenLanded.current = landed;
  }, [landed, refresh]);

  const note = (id: string, n: OrderNote | undefined) => setNotes((s) => ({ ...s, [id]: n }));

  const onDispatch = useCallback((o: ToDispatch) => {
    try {
      dispatchOrder({ id: o.order_id, reference: o.public_reference });
      note(o.order_id, { tone: "info", words: "Dispatch queued: it sends now, or when this phone is back online." });
    } catch (e) {
      note(o.order_id, { tone: "danger", words: e instanceof Error ? e.message : "This dispatch could not be queued." });
    }
  }, []);

  const onConfirm = useCallback(
    async (o: OutForDelivery) => {
      const code = codes[o.order_id] ?? "";
      setBusy((s) => ({ ...s, [o.order_id]: "confirm" }));
      const r = await confirmDelivery(o.order_id, code);
      setBusy((s) => ({ ...s, [o.order_id]: undefined }));
      // the code is never kept: a wrong one is typed again, as a new request
      setCodes((s) => ({ ...s, [o.order_id]: "" }));
      if (r.ok) {
        // the order leaves the list on the next read; its confirmation stays above it
        note(o.order_id, undefined);
        setDelivered((s) => [o.public_reference, ...s.filter((x) => x !== o.public_reference)].slice(0, 5));
        live.refresh();
      } else {
        note(o.order_id, { tone: "danger", words: refusalWords(r.error) });
        if (r.error.code === "LOCKED") live.refresh();
      }
    },
    [codes, live],
  );

  const onResend = useCallback(
    async (o: OutForDelivery) => {
      setBusy((s) => ({ ...s, [o.order_id]: "resend" }));
      const r = await resendCode(o.order_id);
      setBusy((s) => ({ ...s, [o.order_id]: undefined }));
      const sent = r.ok && (r.data as { delivery_code_sent?: boolean } | null)?.delivery_code_sent !== false;
      note(
        o.order_id,
        r.ok
          ? { tone: sent ? "success" : "info", words: sent ? "A new code was sent to the buyer." : "A new code is ready; sending it to the buyer failed, so try again shortly." }
          : { tone: "danger", words: refusalWords(r.error) },
      );
      live.refresh();
    },
    [live],
  );

  return (
    <DeliveriesView
      view={live.view}
      error={live.error}
      loading={live.loading}
      offline={live.offline}
      now={now}
      section={section}
      queued={queued}
      codes={codes}
      busy={busy}
      notes={notes}
      delivered={delivered}
      onCode={(id, c) => setCodes((s) => ({ ...s, [id]: c }))}
      onDispatch={onDispatch}
      onConfirm={(o) => void onConfirm(o)}
      onResend={(o) => void onResend(o)}
      onRefresh={live.refresh}
      onBack={onBack}
      safeTop={onBack ? insets.top : 0}
      safeBottom={onBack ? insets.bottom : 0}
      testID={section === "dispatch" ? "tab-dispatch" : section === "deliver" ? "tab-deliveries" : "deliveries"}
    />
  );
}
