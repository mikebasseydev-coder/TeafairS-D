// Finance's "Transfers to clear" (B8c). Pure. Each bank transfer order waits
// with its shop, warehouse, total and who placed it; the officer types the
// bank's transfer reference from the statement and clears it, online only.
// An order the officer placed or sold is shown without the button: someone
// else in Finance clears it. Cleared today (the Lagos day, B8d: always
// shown, empty or not) is listed under, with the reference. At 360 dp each card stacks; the list ends above the keyboard.
import { View } from "react-native";
import type { AppError } from "@/shared/network/errors";
import { lagosTime, naira } from "@/shared/format";
import { Badge, Banner, Button, Card, EmptyState, Field, KeyboardAwareScroll, SectionHead, SkeletonList, Text, TileCaption } from "@/shared/ui";
import { financeRefusal, referenceRefusal, type ClearedTransfer, type TransferToClear, type Transfers } from "../services/finance-reply";

export type TransferNote = { tone: "success" | "danger" | "info"; words: string };

export type TransfersViewProps = {
  view: Transfers | null;
  error: AppError | null;
  loading: boolean;
  offline: boolean;
  refs: Record<string, string>;
  busy: Record<string, boolean>;
  notes: Record<string, TransferNote | undefined>;
  onRef: (orderId: string, ref: string) => void;
  onClear: (t: TransferToClear) => void;
  onRefresh: () => void;
  testID?: string;
};

function ToClearCard({ t, p }: { t: TransferToClear; p: TransfersViewProps }) {
  const ref = p.refs[t.order_id] ?? "";
  const busy = !!p.busy[t.order_id];
  const why = ref ? referenceRefusal(ref) : null;
  const note = p.notes[t.order_id];
  return (
    <Card testID={`transfer-${t.reference}`}>
      <View style={{ gap: 8 }}>
        <View style={{ gap: 4 }}>
          <View className="flex-row flex-wrap items-center justify-between" style={{ gap: 8 }}>
            <Text variant="heading" tabular style={{ letterSpacing: 0.5 }}>
              {t.reference}
            </Text>
            <Text variant="heading" tabular testID={`transfer-amount-${t.reference}`}>
              {naira(t.total_amount)}
            </Text>
          </View>
          <Text variant="body">{t.shop_name}</Text>
          {Number(t.credit_applied) > 0 && t.to_pay ? (
            <TileCaption testID={`transfer-to-pay-${t.reference}`}>
              Stock credit {naira(t.credit_applied)} applied · clear {naira(t.to_pay)} by transfer
            </TileCaption>
          ) : null}
          <TileCaption>
            {[t.warehouse, t.territory].filter(Boolean).join(" · ")}
            {t.placed_by ? ` · placed by ${t.placed_by}` : ""} · {lagosTime(t.placed_at)}
          </TileCaption>
        </View>
        {t.can_clear ? (
          <>
            <Field
              label="Bank transfer reference"
              hint={why ?? "As it reads on the bank statement, for exactly this amount"}
              value={ref}
              onChangeText={(s) => p.onRef(t.order_id, s)}
              autoCapitalize="characters"
              maxLength={60}
              editable={!p.offline && !busy}
              testID={`transfer-ref-${t.reference}`}
            />
            <Button
              label="Clear transfer"
              icon="check"
              onPress={() => p.onClear(t)}
              busy={busy}
              disabled={p.offline || busy || !ref || !!why}
              testID={`transfer-clear-${t.reference}`}
            />
          </>
        ) : (
          <View className="flex-row">
            <Badge tone="neutral" label="You placed or sold this order: another officer clears it" testID={`transfer-not-yours-${t.reference}`} />
          </View>
        )}
        {note ? <Banner tone={note.tone} title={note.words} testID={`transfer-note-${t.reference}`} /> : null}
      </View>
    </Card>
  );
}

function ClearedRow({ c }: { c: ClearedTransfer }) {
  return (
    <Card testID={`transfer-cleared-${c.reference}`}>
      <View style={{ gap: 4 }}>
        <View className="flex-row flex-wrap items-center justify-between" style={{ gap: 8 }}>
          <Text variant="body" tabular>
            {c.reference}
          </Text>
          <Badge tone="success" label="Cleared" />
        </View>
        <TileCaption>
          {c.shop_name} · {naira(c.total_amount)} · {c.transfer_reference}
        </TileCaption>
        <TileCaption>
          {lagosTime(c.cleared_at)}
          {c.cleared_by ? ` by ${c.cleared_by}` : ""}
        </TileCaption>
      </View>
    </Card>
  );
}

export function TransfersView(p: TransfersViewProps) {
  const v = p.view;
  return (
    <View className="flex-1 bg-canvas">
      <KeyboardAwareScroll contentContainerStyle={{ padding: 16, gap: 16 }} paddingBottom={24} revealBelow={96} testID={p.testID ?? "finance-transfers"}>
        <View style={{ gap: 4 }}>
          <Text variant="title">Transfers to clear</Text>
          <TileCaption>Bank transfer orders ship from a warehouse or depot only once Finance clears the money.</TileCaption>
        </View>
        {p.offline ? (
          <Banner tone="warning" title="Unavailable offline" message="Clearing a transfer needs a connection." testID="finance-offline" />
        ) : null}
        {p.error && !p.offline ? (
          <Banner tone="danger" title={financeRefusal(p.error)} action={{ label: "Try again", onPress: p.onRefresh }} testID="finance-error" />
        ) : null}
        {p.loading && !v ? <SkeletonList rows={3} testID="finance-loading" /> : null}
        {v ? (
          <>
            <View style={{ gap: 8 }} testID="finance-to-clear">
              <SectionHead title="To clear" count={v.to_clear.length} note="Match each against the bank statement" />
              {v.to_clear.length === 0 ? (
                <EmptyState title="Nothing to clear" message="New bank transfer orders appear here." testID="finance-empty" />
              ) : (
                v.to_clear.map((t) => <ToClearCard key={t.order_id} t={t} p={p} />)
              )}
            </View>
            <View style={{ gap: 8 }} testID="finance-cleared-today">
              <SectionHead title="Cleared today" count={v.cleared_today.length} note="Since midnight, Lagos time" />
              {v.cleared_today.length === 0 ? (
                <TileCaption testID="finance-cleared-none">Nothing cleared yet today.</TileCaption>
              ) : (
                v.cleared_today.map((c) => <ClearedRow key={c.order_id} c={c} />)
              )}
            </View>
          </>
        ) : null}
      </KeyboardAwareScroll>
    </View>
  );
}
