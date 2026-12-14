// A fulfilment desk's Orders (B8b, B8c): the STOCKIST's cash and transfer
// trade orders at their depot, or the logistics manager's bank transfer
// orders at the Central/Regional warehouses, by stage. A bank transfer Finance
// has not cleared sits read-only under "Awaiting Finance", with no button: the
// warehouse never approves a transfer or takes money. A paid order is never
// refused at the desk. Monvelo orders at the warehouse are listed, read-only. Pure: the live screen hands it everything. Confirm, refuse and
// dispatch are queued (they wait offline); the delivery code, a new code and
// "Call shop" need a connection, so offline their buttons are off and say
// why. At 360 dp each card stacks: reference and total, the shop, its lines,
// then the actions, two to a row at most; the list ends 24 dp above the
// system bar and above the soft keyboard. A focused field scrolls up with
// room for its hint and the button under it, so the delivery code and
// Confirm delivery stay in sight while typing (Redmi 14C, 2026-12-13).
import { View } from "react-native";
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
  KeyboardAwareScroll,
  SectionHead,
  SkeletonList,
  Text,
  TileCaption,
} from "@/shared/ui";
import {
  SETTLEMENT_WORDS,
  canRefuse,
  deskRefusal,
  isTradeCode,
  monveloWords,
  tradeCodeState,
  type Desk,
  type DeskOrders,
  type MonveloOrderRow,
  type TradeOrder,
} from "../services/desk-reply";

export type OrderNote = { tone: "success" | "danger" | "info"; words: string };
export type OrderBusy = "confirm" | "resend" | "call" | undefined;

export type DeskOrdersViewProps = {
  desk: Desk;
  view: DeskOrders | null;
  error: AppError | null;
  loading: boolean;
  offline: boolean;
  now: number;
  /** The latest queued write of each order on this phone, by order id. */
  queued: Record<string, QueueStatus>;
  codes: Record<string, string>;
  tracking: Record<string, string>;
  /** An open refusal, by order id: the reason being typed. */
  refusing: Record<string, string | undefined>;
  busy: Record<string, OrderBusy>;
  notes: Record<string, OrderNote | undefined>;
  onCode: (orderId: string, code: string) => void;
  onTracking: (orderId: string, t: string) => void;
  onConfirmOrder: (o: TradeOrder) => void;
  onStartRefuse: (o: TradeOrder) => void;
  onRefuseReason: (orderId: string, reason: string) => void;
  onCancelRefuse: (o: TradeOrder) => void;
  onRefuse: (o: TradeOrder) => void;
  onDispatch: (o: TradeOrder) => void;
  onConfirmDelivery: (o: TradeOrder) => void;
  onSendCode: (o: TradeOrder) => void;
  onCallShop: (o: TradeOrder) => void;
  onRefresh: () => void;
  testID?: string;
};

/** Under a focused field: its hint (6 + 20), the gap (8) and a 48 dp button, with room to spare. */
const REVEAL_BELOW = 96;

const QUEUED_WORDS: Record<QueueStatus, string> = { PENDING: "Waiting to send", IN_FLIGHT: "Sending", TERMINAL: "Needs attention", DONE: "Sent" };

function TradeNote({ note, testID }: { note?: OrderNote; testID: string }) {
  if (!note) return null;
  return <Banner tone={note.tone} title={note.words} testID={testID} />;
}

function Pair({ children }: { children: React.ReactNode }) {
  return (
    <View className="flex-row flex-wrap" style={{ gap: 8 }}>
      {children}
    </View>
  );
}

function Half({ children }: { children: React.ReactNode }) {
  return <View style={{ flexGrow: 1, flexBasis: 140 }}>{children}</View>;
}

function OrderHead({ o }: { o: TradeOrder }) {
  return (
    <View style={{ gap: 4 }}>
      <View className="flex-row flex-wrap items-center justify-between" style={{ gap: 8 }}>
        <Text variant="heading" tabular style={{ letterSpacing: 0.5 }}>
          {o.reference}
        </Text>
        <Text variant="heading" tabular>
          {naira(o.total_amount)}
        </Text>
      </View>
      <Text variant="body">{o.shop_name}</Text>
      {o.address ? <TileCaption>{o.address}</TileCaption> : null}
      <View className="flex-row flex-wrap items-center" style={{ gap: 8 }}>
        <Badge tone="neutral" label={SETTLEMENT_WORDS[o.settlement_method]} />
        {o.fulfilment_mode === "STOCKIST_PICKUP" ? (
          <Badge tone="info" label="Retailer collects here" testID={`trade-mode-${o.reference}`} />
        ) : o.customer_kind === "PREMISE" ? (
          <Badge tone="info" label="Dispatch to retailer" testID={`trade-mode-${o.reference}`} />
        ) : null}
        <TileCaption>Placed {lagosTime(o.placed_at)}</TileCaption>
      </View>
      {o.warehouse ? <TileCaption>{o.warehouse}</TileCaption> : null}
      {o.payment_cleared && o.transfer_reference ? (
        <TileCaption testID={`trade-cleared-${o.reference}`}>
          Finance cleared transfer {o.transfer_reference}
          {o.cleared_at ? ` at ${lagosTime(o.cleared_at)}` : ""}
        </TileCaption>
      ) : null}
      {o.lines.map((l) => (
        <TileCaption key={l.sku_code}>
          {l.qty} × {l.product_name ?? l.sku_code}
          {l.size_label ? ` ${l.size_label}` : ""}
        </TileCaption>
      ))}
    </View>
  );
}

function QueuedBadge({ o, p }: { o: TradeOrder; p: DeskOrdersViewProps }) {
  const q = p.queued[o.order_id];
  if (!q) return null;
  return (
    <View className="flex-row">
      <Badge tone={queueTone[q]} label={QUEUED_WORDS[q]} testID={`trade-queued-${o.reference}`} />
    </View>
  );
}

function AwaitingFinanceCard({ o }: { o: TradeOrder }) {
  return (
    <Card testID={`trade-awaiting-${o.reference}`}>
      <View style={{ gap: 8 }}>
        <OrderHead o={o} />
        <View className="flex-row">
          <Badge
            tone="warning"
            label={o.status === "AWAITING_RELEASE" ? "Paid · awaiting logistics release" : "Awaiting Finance transfer approval"}
            testID={`trade-awaiting-badge-${o.reference}`}
          />
        </View>
        <TileCaption>
          {o.status === "AWAITING_RELEASE"
            ? "Finance cleared the payment. It unlocks for confirming once the logistics manager releases the stock."
            : "It unlocks once Finance clears the bank transfer and logistics releases the stock. The desk takes no payment."}
        </TileCaption>
      </View>
    </Card>
  );
}

function MonveloRow({ o }: { o: MonveloOrderRow }) {
  return (
    <Card testID={`trade-monvelo-${o.reference}`}>
      <View style={{ gap: 4 }}>
        <View className="flex-row flex-wrap items-center justify-between" style={{ gap: 8 }}>
          <Text variant="body" tabular>
            {o.reference}
          </Text>
          <Badge tone="neutral" label={monveloWords(o.status)} />
        </View>
        <TileCaption>
          {o.shop_name} · {naira(o.total_amount)}
          {o.warehouse ? ` · ${o.warehouse}` : ""}
        </TileCaption>
      </View>
    </Card>
  );
}

function ConfirmCard({ o, p }: { o: TradeOrder; p: DeskOrdersViewProps }) {
  const reason = p.refusing[o.order_id];
  const q = p.queued[o.order_id];
  return (
    <Card testID={`trade-new-${o.reference}`}>
      <View style={{ gap: 8 }}>
        <OrderHead o={o} />
        {q ? (
          <QueuedBadge o={o} p={p} />
        ) : reason !== undefined ? (
          <View style={{ gap: 8 }}>
            <Field
              label="Why are you refusing it?"
              hint="The rep who placed it sees this"
              value={reason}
              onChangeText={(s) => p.onRefuseReason(o.order_id, s)}
              maxLength={300}
              testID={`trade-reason-${o.reference}`}
            />
            <Pair>
              <Half>
                <Button label="Refuse order" variant="primary" onPress={() => p.onRefuse(o)} testID={`trade-refuse-send-${o.reference}`} />
              </Half>
              <Half>
                <Button label="Keep it" variant="secondary" onPress={() => p.onCancelRefuse(o)} testID={`trade-refuse-cancel-${o.reference}`} />
              </Half>
            </Pair>
          </View>
        ) : (
          <Pair>
            <Half>
              <Button label="Confirm" icon="check" onPress={() => p.onConfirmOrder(o)} testID={`trade-confirm-${o.reference}`} />
            </Half>
            {canRefuse(o) ? (
              <Half>
                <Button label="Refuse" variant="secondary" onPress={() => p.onStartRefuse(o)} testID={`trade-refuse-${o.reference}`} />
              </Half>
            ) : null}
          </Pair>
        )}
        <TradeNote note={p.notes[o.order_id]} testID={`trade-note-${o.reference}`} />
      </View>
    </Card>
  );
}

function TradeDispatchCard({ o, p }: { o: TradeOrder; p: DeskOrdersViewProps }) {
  const q = p.queued[o.order_id];
  return (
    <Card testID={`trade-dispatch-${o.reference}`}>
      <View style={{ gap: 8 }}>
        <OrderHead o={o} />
        {o.confirmed_at ? <TileCaption>Confirmed {lagosTime(o.confirmed_at)}: the stock is held for it.</TileCaption> : null}
        {!o.owner_email_on_file ? (
          <Banner
            tone="warning"
            title="No verified owner email"
            message="The delivery code goes to the shop owner's email, so this order cannot be dispatched until the owner has one."
            testID={`trade-no-email-${o.reference}`}
          />
        ) : q && q !== "DONE" ? (
          <QueuedBadge o={o} p={p} />
        ) : (
          <View style={{ gap: 8 }}>
            <Field
              label="Tracking or rider (optional)"
              value={p.tracking[o.order_id] ?? ""}
              onChangeText={(s) => p.onTracking(o.order_id, s)}
              maxLength={100}
              testID={`trade-tracking-${o.reference}`}
            />
            <Button label="Dispatch order" icon="truck" arrow onPress={() => p.onDispatch(o)} testID={`trade-dispatch-button-${o.reference}`} />
          </View>
        )}
        <TradeNote note={p.notes[o.order_id]} testID={`trade-note-${o.reference}`} />
      </View>
    </Card>
  );
}

function TransitCard({ o, p }: { o: TradeOrder; p: DeskOrdersViewProps }) {
  const state = tradeCodeState(o, p.now);
  const code = p.codes[o.order_id] ?? "";
  const busy = p.busy[o.order_id];
  const online = !p.offline;
  return (
    <Card testID={`trade-transit-${o.reference}`} accent={state.tone}>
      <View style={{ gap: 8 }}>
        <OrderHead o={o} />
        <View className="flex-row flex-wrap items-center" style={{ gap: 8 }}>
          {o.dispatched_at ? <TileCaption>Dispatched {lagosTime(o.dispatched_at)}</TileCaption> : null}
          <Badge tone={state.tone} label={state.words} testID={`trade-code-state-${o.reference}`} />
        </View>
        <Field
          label="Delivery code"
          hint="The six digits the owner reads from their email"
          variant="code"
          placeholder="••••••"
          value={code}
          onChangeText={(s) => p.onCode(o.order_id, s.replace(/\D/g, "").slice(0, 6))}
          keyboardType="number-pad"
          maxLength={6}
          editable={state.canConfirm && online && !busy}
          testID={`trade-code-${o.reference}`}
        />
        <Button
          label="Confirm delivery"
          onPress={() => p.onConfirmDelivery(o)}
          busy={busy === "confirm"}
          disabled={!online || !state.canConfirm || !isTradeCode(code) || !!busy}
          testID={`trade-deliver-${o.reference}`}
        />
        <Pair>
          <Half>
            <Button
              label="Send new code"
              variant="secondary"
              onPress={() => p.onSendCode(o)}
              busy={busy === "resend"}
              disabled={!online || !!busy}
              testID={`trade-resend-${o.reference}`}
            />
          </Half>
          <Half>
            <Button
              label={o.customer_kind === "PREMISE" ? "Call retailer" : "Call shop"}
              variant="secondary"
              onPress={() => p.onCallShop(o)}
              busy={busy === "call"}
              disabled={!online || !!busy}
              testID={`trade-call-${o.reference}`}
            />
          </Half>
        </Pair>
        {p.offline ? <TileCaption>{"Needs a connection: codes and the shop's number are never kept on this phone."}</TileCaption> : null}
        <TradeNote note={p.notes[o.order_id]} testID={`trade-note-${o.reference}`} />
      </View>
    </Card>
  );
}

function ClosedRow({ o }: { o: TradeOrder }) {
  const delivered = o.status === "DELIVERED";
  return (
    <Card testID={`trade-closed-${o.reference}`}>
      <View style={{ gap: 4 }}>
        <View className="flex-row flex-wrap items-center justify-between" style={{ gap: 8 }}>
          <Text variant="body" tabular>
            {o.reference}
          </Text>
          <Badge tone={delivered ? "success" : "danger"} label={delivered ? "Delivered" : "Refused"} />
        </View>
        <TileCaption>
          {o.shop_name} · {naira(o.total_amount)}
          {o.closed_at ? ` · ${lagosTime(o.closed_at)}` : ""}
        </TileCaption>
        {o.refusal_reason ? <TileCaption>{o.refusal_reason}</TileCaption> : null}
      </View>
    </Card>
  );
}

export function DeskOrdersView(p: DeskOrdersViewProps) {
  const v = p.view;
  const depot = p.desk === "depot";
  const id = depot ? "stockist" : "warehouse";
  const has = !!v && v.sites.length > 0;
  const empty =
    v && v.awaiting_finance.length + v.to_confirm.length + v.to_dispatch.length + v.in_transit.length + v.closed_today.length + v.monvelo.length === 0;
  return (
    <View className="flex-1 bg-canvas">
      <KeyboardAwareScroll contentContainerStyle={{ padding: 16, gap: 16 }} paddingBottom={24} revealBelow={REVEAL_BELOW} testID={p.testID ?? `${id}-orders`}>
        <View style={{ gap: 4 }}>
          <Text variant="title">Orders</Text>
          {v && has ? <TileCaption>{v.sites.map((d) => d.name).join(", ")}</TileCaption> : null}
        </View>
        {p.offline ? (
          <Banner
            tone="warning"
            title="Unavailable offline"
            message={`Confirm${depot ? ", refuse" : ""} and dispatch wait in this phone's queue. Delivery codes and calls need a connection.`}
            testID={`${id}-orders-offline`}
          />
        ) : null}
        {p.error && !p.offline ? (
          <Banner tone="danger" title={deskRefusal(p.error)} action={{ label: "Try again", onPress: p.onRefresh }} testID={`${id}-orders-error`} />
        ) : null}
        {p.loading && !v ? <SkeletonList rows={3} testID={`${id}-orders-loading`} /> : null}
        {v && v.sites.length === 0 ? (
          depot ? (
            <EmptyState title="No depot yet" message={"You will see orders here once a client service manager names you as a depot's stockist."} testID="stockist-no-depot" />
          ) : (
            <EmptyState title="No warehouse yet" message="Orders appear here once your brand has a central or regional warehouse." testID="warehouse-no-site" />
          )
        ) : null}

        {v && has ? (
          <>
            <View style={{ gap: 8 }} testID={depot ? "stockist-awaiting" : "warehouse-awaiting-finance"}>
              <SectionHead
                title={depot ? "Awaiting approval" : "Awaiting Finance"}
                count={v.awaiting_finance.length}
                note={depot ? "Finance clears, then logistics releases" : "Bank transfers not yet cleared"}
              />
              {v.awaiting_finance.length === 0 ? (
                <TileCaption>{depot ? "No order is waiting for approval." : "No transfer is waiting for Finance."}</TileCaption>
              ) : (
                v.awaiting_finance.map((o) => <AwaitingFinanceCard key={o.order_id} o={o} />)
              )}
            </View>
            <View style={{ gap: 8 }} testID={`${id}-to-confirm`}>
              <SectionHead title="To confirm" count={v.to_confirm.length} note={depot ? "Paid and released to your depot" : "Paid: Finance cleared the transfer"} />
              {v.to_confirm.length === 0 ? <TileCaption>No new order is waiting.</TileCaption> : v.to_confirm.map((o) => <ConfirmCard key={o.order_id} o={o} p={p} />)}
            </View>
            <View style={{ gap: 8 }} testID={`${id}-to-dispatch`}>
              <SectionHead title="To dispatch" count={v.to_dispatch.length} note="Confirmed, stock held" />
              {v.to_dispatch.length === 0 ? <TileCaption>Nothing is ready to leave.</TileCaption> : v.to_dispatch.map((o) => <TradeDispatchCard key={o.order_id} o={o} p={p} />)}
            </View>
            <View style={{ gap: 8 }} testID={`${id}-in-transit`}>
              <SectionHead title="In transit" count={v.in_transit.length} note="Confirm with the owner's code" />
              {v.in_transit.length === 0 ? <TileCaption>Nothing is on the road.</TileCaption> : v.in_transit.map((o) => <TransitCard key={o.order_id} o={o} p={p} />)}
            </View>
            {v.closed_today.length > 0 ? (
              <View style={{ gap: 8 }} testID={`${id}-closed`}>
                <SectionHead title="Closed today" count={v.closed_today.length} />
                {v.closed_today.map((o) => (
                  <ClosedRow key={o.order_id} o={o} />
                ))}
              </View>
            ) : null}
            {v.monvelo.length > 0 ? (
              <View style={{ gap: 8 }} testID="warehouse-monvelo">
                <SectionHead title="Monvelo orders" count={v.monvelo.length} note="Read-only: Monvelo dispatches these" />
                {v.monvelo.map((o) => (
                  <MonveloRow key={o.order_id} o={o} />
                ))}
              </View>
            ) : null}
          </>
        ) : null}
        {empty && has ? (
          <EmptyState title="All caught up" message={depot ? "New orders for your depot will appear here." : "New orders for your warehouses will appear here."} testID={`${id}-orders-empty`} />
        ) : null}
      </KeyboardAwareScroll>
    </View>
  );
}
