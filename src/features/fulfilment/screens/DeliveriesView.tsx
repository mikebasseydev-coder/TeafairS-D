// Deliveries (B5b): web orders to dispatch, and orders out for delivery to
// confirm with the buyer's four-digit code. Pure: the live screen and the
// gallery samples hand it everything. Dispatch is queued (it waits offline);
// the code and a resend need a connection, so offline their buttons are off
// and say why. At 360 dp (Redmi 14C, user 2026-12-04): the section heads
// carry their counts, a delivery's code state sits beside its dispatch time,
// the code box is compact, and the list ends 24 dp above the system bar (and
// above the soft keyboard, which edge-to-edge Android does not make room for).
import { useRef } from "react";
import { ScrollView, View } from "react-native";
import type { AppError } from "@/shared/network/errors";
import { queueTone, type QueueStatus } from "@/shared/network/queue/queue-tone";
import { lagosTime, naira } from "@/shared/format";
import {
  Badge,
  Banner,
  Button,
  Card,
  EmptyState,
  Field,
  SectionHead,
  SkeletonList,
  Text,
  TileCaption,
  useKeyboardOverlap,
  type MeasurableView,
} from "@/shared/ui";
import { codeState, isCode, refusalWords, type FulfilmentQueue, type OutForDelivery, type ToDispatch } from "../services/fulfilment-reply";

export type DeliveriesSection = "all" | "dispatch" | "deliver";
export type OrderNote = { tone: "success" | "danger" | "info"; words: string };

export type DeliveriesViewProps = {
  view: FulfilmentQueue | null;
  error: AppError | null;
  loading: boolean;
  offline: boolean;
  now: number;
  section: DeliveriesSection;
  /** Dispatches still in this phone's queue, by order id. */
  queued: Record<string, QueueStatus>;
  codes: Record<string, string>;
  busy: Record<string, "confirm" | "resend" | undefined>;
  notes: Record<string, OrderNote | undefined>;
  /** References confirmed delivered from this screen: the order leaves the list, its confirmation stays. */
  delivered?: string[];
  onCode: (orderId: string, code: string) => void;
  onDispatch: (o: ToDispatch) => void;
  onConfirm: (o: OutForDelivery) => void;
  onResend: (o: OutForDelivery) => void;
  onRefresh: () => void;
  onBack?: () => void;
  /** Off where the screen's own header already names it (the gallery sample). */
  showTitle?: boolean;
  safeTop?: number;
  safeBottom?: number;
  testID?: string;
};

const QUEUED_WORDS: Record<QueueStatus, string> = { PENDING: "Waiting to send", IN_FLIGHT: "Sending", TERMINAL: "Needs attention", DONE: "Sent" };

function Note({ note, testID }: { note?: OrderNote; testID: string }) {
  if (!note) return null;
  return <Banner tone={note.tone} title={note.words} testID={testID} />;
}

function DispatchCard({ o, p }: { o: ToDispatch; p: DeliveriesViewProps }) {
  const q = p.queued[o.order_id];
  return (
    <Card testID={`dispatch-${o.public_reference}`}>
      <View style={{ gap: 8 }}>
        <View className="flex-row flex-wrap items-center justify-between" style={{ gap: 8 }}>
          <Text variant="heading" tabular style={{ letterSpacing: 0.5 }}>
            {o.public_reference}
          </Text>
          <Text variant="heading" tabular>
            {naira(o.total_amount)}
          </Text>
        </View>
        <View className="flex-row flex-wrap items-center" style={{ gap: 8 }}>
          <TileCaption>
            {o.line_count} line{o.line_count === 1 ? "" : "s"}
          </TileCaption>
          <Badge tone="success" label="Paid" />
        </View>
        <TileCaption>Placed {lagosTime(o.placed_at)}</TileCaption>
        {q ? (
          <View className="flex-row">
            <Badge tone={queueTone[q]} label={QUEUED_WORDS[q]} testID={`dispatch-queued-${o.public_reference}`} />
          </View>
        ) : (
          <Button label="Dispatch order" icon="truck" arrow onPress={() => p.onDispatch(o)} testID={`dispatch-button-${o.public_reference}`} />
        )}
        <Note note={p.notes[o.order_id]} testID={`dispatch-note-${o.public_reference}`} />
      </View>
    </Card>
  );
}

function DeliverCard({ o, p }: { o: OutForDelivery; p: DeliveriesViewProps }) {
  const state = codeState(o, p.now);
  const code = p.codes[o.order_id] ?? "";
  const busy = p.busy[o.order_id];
  const online = !p.offline;
  return (
    <Card testID={`deliver-${o.public_reference}`} accent={state.tone}>
      <View style={{ gap: 8 }}>
        <View className="flex-row flex-wrap items-center justify-between" style={{ gap: 8 }}>
          <Text variant="heading" tabular style={{ letterSpacing: 0.5 }}>
            {o.public_reference}
          </Text>
          <Text variant="heading" tabular>
            {naira(o.total_amount)}
          </Text>
        </View>
        <View className="flex-row flex-wrap items-center" style={{ gap: 8 }}>
          <TileCaption>Dispatched {lagosTime(o.dispatched_at)}</TileCaption>
          <Badge tone={state.tone} label={state.words} testID={`code-state-${o.public_reference}`} />
        </View>
        {o.delivered_via === "COURIER" ? <TileCaption>You deliver as the warehouse courier.</TileCaption> : null}
        <Field
          label="Delivery code"
          hint="The four digits the buyer reads out"
          variant="code"
          placeholder="••••"
          value={code}
          onChangeText={(s) => p.onCode(o.order_id, s.replace(/\D/g, "").slice(0, 4))}
          keyboardType="number-pad"
          maxLength={4}
          editable={state.canConfirm && online && !busy}
          testID={`code-${o.public_reference}`}
        />
        <View className="flex-row flex-wrap" style={{ gap: 8 }}>
          <View style={{ flexGrow: 1, flexBasis: 140 }}>
            <Button
              label="Confirm delivery"
              onPress={() => p.onConfirm(o)}
              busy={busy === "confirm"}
              disabled={!online || !state.canConfirm || !isCode(code) || !!busy}
              testID={`confirm-${o.public_reference}`}
            />
          </View>
          <View style={{ flexGrow: 1, flexBasis: 140 }}>
            <Button
              label="Resend code"
              variant="secondary"
              onPress={() => p.onResend(o)}
              busy={busy === "resend"}
              disabled={!online || !!busy}
              testID={`resend-${o.public_reference}`}
            />
          </View>
        </View>
        {p.offline ? <TileCaption>Needs a connection: delivery codes are never queued.</TileCaption> : null}
        <Note note={p.notes[o.order_id]} testID={`deliver-note-${o.public_reference}`} />
      </View>
    </Card>
  );
}

export function DeliveriesView(p: DeliveriesViewProps) {
  const showDispatch = p.section !== "deliver" && (p.view?.can_dispatch ?? true);
  const showDeliver = p.section !== "dispatch";
  const dispatch = p.view?.to_dispatch ?? [];
  const deliver = p.view?.out_for_delivery ?? [];
  const title = p.section === "dispatch" ? "Dispatch" : "Deliveries";
  const frame = useRef<MeasurableView>(null);
  const keyboard = useKeyboardOverlap(frame);
  const showTitle = p.showTitle ?? true;
  return (
    <View ref={frame} onLayout={keyboard.onLayout} className="flex-1 bg-canvas">
      <ScrollView
        className="flex-1 bg-canvas"
        contentContainerStyle={{ padding: 16, paddingTop: (p.safeTop ?? 0) + 16, paddingBottom: (p.safeBottom ?? 0) + 24 + keyboard.overlap, gap: 16 }}
        keyboardShouldPersistTaps="handled"
        testID={p.testID ?? "deliveries"}
      >
        {showTitle || p.onBack ? (
          <View className="flex-row flex-wrap items-center justify-between" style={{ gap: 8 }}>
            {showTitle ? <Text variant="title">{title}</Text> : <View />}
            {p.onBack ? <Button label="Back" variant="secondary" onPress={p.onBack} testID="deliveries-back" /> : null}
          </View>
        ) : null}
        {p.offline ? (
          <Banner
            tone="warning"
            title="Unavailable offline"
            message="A dispatch you send now waits in this phone's queue. Delivery codes need a connection."
            testID="deliveries-offline"
          />
        ) : null}
        {p.error && !p.offline ? (
          <Banner tone="danger" title={refusalWords(p.error)} action={{ label: "Try again", onPress: p.onRefresh }} testID="deliveries-error" />
        ) : null}
        {(p.delivered ?? []).map((ref) => (
          <Banner key={ref} tone="success" title={`${ref} delivered.`} testID={`delivered-${ref}`} />
        ))}
        {p.loading && !p.view ? <SkeletonList rows={3} testID="deliveries-loading" /> : null}

        {p.view && showDispatch ? (
          <View style={{ gap: 8 }} testID="deliveries-dispatch">
            <SectionHead title="To dispatch" count={dispatch.length} note="Paid, ready for the rider" testID="deliveries-dispatch-head" />
            {dispatch.length === 0 ? (
              <TileCaption>No paid web order is waiting for dispatch.</TileCaption>
            ) : (
              dispatch.map((o) => <DispatchCard key={o.order_id} o={o} p={p} />)
            )}
          </View>
        ) : null}

        {p.view && showDeliver ? (
          <View style={{ gap: 8 }} testID="deliveries-deliver">
            <SectionHead title="Out for delivery" count={deliver.length} note="Awaiting handoff" testID="deliveries-deliver-head" />
            {deliver.length === 0 ? (
              <TileCaption>Nothing is out for delivery in your area.</TileCaption>
            ) : (
              deliver.map((o) => <DeliverCard key={o.order_id} o={o} p={p} />)
            )}
          </View>
        ) : null}

        {p.view && dispatch.length === 0 && deliver.length === 0 ? (
          <EmptyState title="All caught up" message="Paid web orders and deliveries in your scope will appear here." testID="deliveries-empty" />
        ) : null}
      </ScrollView>
    </View>
  );
}
