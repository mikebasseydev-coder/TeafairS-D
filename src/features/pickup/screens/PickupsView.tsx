// The shop owner's Pickups and credit (B9). Pure. The stock credit first (what
// the shop has earned from handovers, what it can still use, and its unpaid
// bank transfer restocks the credit can pay), then each pickup: awaiting
// Finance (hand nothing over), paid (put it on the counter), on the counter
// (type the collector's code), collected (credited). At 360 dp everything
// stacks; the list ends above the keyboard.
import { View } from "react-native";
import type { AppError } from "@/shared/network/errors";
import { lagosTime, naira } from "@/shared/format";
import { Badge, Banner, Button, Card, EmptyState, Field, KeyboardAwareScroll, SectionHead, SkeletonList, StatCell, StatStrip, Text, TileCaption } from "@/shared/ui";
import {
  creditFor,
  isPickupCode,
  pickupRefusal,
  pickupState,
  type RedeemableOrder,
  type ShopPickup,
  type ShopPickups,
} from "../services/pickup-reply";

export type PickupNote = { tone: "success" | "danger" | "info"; words: string };
export type PickupBusy = "ready" | "confirm" | "resend" | "credit";

export type PickupsViewProps = {
  view: ShopPickups | null;
  error: AppError | null;
  loading: boolean;
  offline: boolean;
  codes: Record<string, string>;
  busy: Record<string, PickupBusy | undefined>;
  notes: Record<string, PickupNote | undefined>;
  onCode: (orderId: string, code: string) => void;
  onReady: (p: ShopPickup) => void;
  onConfirm: (p: ShopPickup) => void;
  onResend: (p: ShopPickup) => void;
  onUseCredit: (o: RedeemableOrder) => void;
  onRefresh: () => void;
  testID?: string;
};

function CreditPanel({ v, p }: { v: ShopPickups; p: PickupsViewProps }) {
  const shops = v.credits.length > 0 ? v.credits : [];
  return (
    <View style={{ gap: 8 }} testID="pickup-credit">
      <SectionHead title="Stock credit" note="Earned on each verified handover" />
      {shops.length === 0 ? (
        <TileCaption testID="pickup-credit-none">
          {`No credit yet. Each handover verified with the collector's code earns the goods' full wholesale value back as stock credit, plus ${naira(v.handling_fee_per_unit)} a unit.`}
        </TileCaption>
      ) : (
        shops.map((c) => (
          <Card key={c.shop_id} testID={`pickup-credit-${c.shop_id}`}>
            <View style={{ gap: 8 }}>
              <Text variant="body">{c.shop_name}</Text>
              <StatStrip>
                <StatCell label="Available" value={naira(c.available)} testID={`pickup-credit-available-${c.shop_id}`} />
                <StatCell label="Earned" value={naira(Number(c.stock_replacement) + Number(c.handling))} note={`${naira(c.handling)} handling`} />
              </StatStrip>
              {Number(c.redeemed) > 0 ? <TileCaption>{naira(c.redeemed)} used on restocks</TileCaption> : null}
            </View>
          </Card>
        ))
      )}
      {v.redeemable.length > 0 ? (
        <View style={{ gap: 8 }} testID="pickup-redeemable">
          <TileCaption>Unpaid bank transfer restocks: credit pays them first, and Finance clears only the rest.</TileCaption>
          {v.redeemable.map((o) => {
            const avail = Number(creditFor(v, o.shop_id).available);
            const busy = p.busy[o.order_id] === "credit";
            const note = p.notes[o.order_id];
            return (
              <Card key={o.order_id} testID={`pickup-redeem-${o.reference}`}>
                <View style={{ gap: 8 }}>
                  <View className="flex-row flex-wrap items-center justify-between" style={{ gap: 8 }}>
                    <Text variant="heading" tabular>
                      {o.reference}
                    </Text>
                    <Text variant="heading" tabular>
                      {naira(o.to_pay)}
                    </Text>
                  </View>
                  <TileCaption>
                    {Number(o.credit_applied) > 0 ? `${naira(o.credit_applied)} credit applied of ${naira(o.total_amount)} · ` : ""}placed{" "}
                    {lagosTime(o.placed_at)}
                  </TileCaption>
                  {Number(o.credit_applied) === 0 ? (
                    <Button
                      label={avail > 0 ? `Use credit (${naira(Math.min(avail, Number(o.total_amount)))})` : "No credit to use"}
                      variant="secondary"
                      onPress={() => p.onUseCredit(o)}
                      busy={busy}
                      disabled={p.offline || busy || avail <= 0}
                      testID={`pickup-use-credit-${o.reference}`}
                    />
                  ) : null}
                  {note ? <Banner tone={note.tone} title={note.words} testID={`pickup-redeem-note-${o.reference}`} /> : null}
                </View>
              </Card>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}

function PickupCard({ o, p }: { o: ShopPickup; p: PickupsViewProps }) {
  const state = pickupState(o);
  const busy = p.busy[o.order_id];
  const note = p.notes[o.order_id];
  const code = p.codes[o.order_id] ?? "";
  const online = !p.offline;
  return (
    <Card testID={`pickup-${o.reference}`}>
      <View style={{ gap: 8 }}>
        <View style={{ gap: 4 }}>
          <View className="flex-row flex-wrap items-center justify-between" style={{ gap: 8 }}>
            <Text variant="heading" tabular style={{ letterSpacing: 0.5 }}>
              {o.reference}
            </Text>
            <Badge tone={state.tone} label={state.words} testID={`pickup-state-${o.reference}`} />
          </View>
          <Text variant="body">{o.collector ? `Collected by ${o.collector}` : "A paired retailer collects"}</Text>
          <TileCaption>
            {o.shop_name} · placed {lagosTime(o.placed_at)}
          </TileCaption>
          {o.lines.map((l) => (
            <TileCaption key={l.sku_code}>
              {l.qty} × {l.product_name ?? l.sku_code}
              {l.size_label ? ` ${l.size_label}` : ""}
            </TileCaption>
          ))}
          <TileCaption testID={`pickup-earns-${o.reference}`}>
            {o.stage === "COMPLETED"
              ? `Credited ${naira(o.credited)}`
              : `Earns ${naira(o.goods_value)} stock credit + ${naira(o.handling_fee)} handling, once the code is verified`}
          </TileCaption>
        </View>
        {o.stage === "AWAITING_FINANCE" ? (
          <TileCaption testID={`pickup-wait-${o.reference}`}>{"Hand nothing over: Teafair has not confirmed the retailer's payment yet."}</TileCaption>
        ) : null}
        {state.canReady ? (
          <Button
            label="Put on the counter"
            icon="check"
            onPress={() => p.onReady(o)}
            busy={busy === "ready"}
            disabled={!online || !!busy}
            testID={`pickup-ready-${o.reference}`}
          />
        ) : null}
        {state.canConfirm || o.stage === "READY_FOR_PICKUP" ? (
          <>
            <Field
              label="Collector's code"
              hint="The six digits the collector reads from their email"
              variant="code"
              placeholder="••••••"
              value={code}
              onChangeText={(s) => p.onCode(o.order_id, s.replace(/\D/g, "").slice(0, 6))}
              keyboardType="number-pad"
              maxLength={6}
              editable={state.canConfirm && online && !busy}
              testID={`pickup-code-${o.reference}`}
            />
            <Button
              label="Confirm handover"
              onPress={() => p.onConfirm(o)}
              busy={busy === "confirm"}
              disabled={!online || !state.canConfirm || !isPickupCode(code) || !!busy}
              testID={`pickup-confirm-${o.reference}`}
            />
            <Button
              label="Send a new code"
              variant="secondary"
              onPress={() => p.onResend(o)}
              busy={busy === "resend"}
              disabled={!online || !!busy}
              testID={`pickup-resend-${o.reference}`}
            />
          </>
        ) : null}
        {note ? <Banner tone={note.tone} title={note.words} testID={`pickup-note-${o.reference}`} /> : null}
      </View>
    </Card>
  );
}

export function PickupsView(p: PickupsViewProps) {
  const v = p.view;
  const open = v ? v.pickups.filter((o) => o.stage !== "COMPLETED" && o.stage !== "CANCELLED") : [];
  const done = v ? v.pickups.filter((o) => o.stage === "COMPLETED") : [];
  return (
    <View className="flex-1 bg-canvas">
      <KeyboardAwareScroll contentContainerStyle={{ padding: 16, gap: 16 }} paddingBottom={24} revealBelow={160} testID={p.testID ?? "pickups"}>
        <View style={{ gap: 4 }}>
          <Text variant="title">Pickups and credit</Text>
          <TileCaption>Paired retailers collect paid orders from your shelf. Teafair pays you back in stock credit.</TileCaption>
        </View>
        {p.offline ? <Banner tone="warning" title="Unavailable offline" message="Handovers and credit need a connection." testID="pickups-offline" /> : null}
        {p.error && !p.offline ? (
          <Banner tone="danger" title={pickupRefusal(p.error)} action={{ label: "Try again", onPress: p.onRefresh }} testID="pickups-error" />
        ) : null}
        {p.loading && !v ? <SkeletonList rows={3} testID="pickups-loading" /> : null}
        {v ? (
          <>
            <CreditPanel v={v} p={p} />
            <View style={{ gap: 8 }} testID="pickups-open">
              <SectionHead title="To hand over" count={open.length} />
              {open.length === 0 ? (
                <EmptyState
                  title="No pickups waiting"
                  message={v.paired ? "Orders your paired retailers place for pickup here appear in this list." : "No retailer is paired with your shop yet."}
                  testID="pickups-empty"
                />
              ) : (
                open.map((o) => <PickupCard key={o.order_id} o={o} p={p} />)
              )}
            </View>
            {done.length > 0 ? (
              <View style={{ gap: 8 }} testID="pickups-done">
                <SectionHead title="Collected" count={done.length} note="The last 7 days" />
                {done.map((o) => (
                  <PickupCard key={o.order_id} o={o} p={p} />
                ))}
              </View>
            ) : null}
          </>
        ) : null}
      </KeyboardAwareScroll>
    </View>
  );
}
