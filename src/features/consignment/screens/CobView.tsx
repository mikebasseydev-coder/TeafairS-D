// The daily close-of-business reconciliation (B8d). Pure. One Lagos business
// day (yesterday by default, or today while it is still open, shown as
// provisional); for each stockist depot: the stock that moved
// (opening + inbound - closing = net outbound, split into delivered, out for
// delivery and other outflows), the units logistics released, and Finance's
// cleared credits for the stock that left. A variance is named in words. The
// logistics manager runs it and signs a closed day off, with a note when it
// does not match; Finance and the TENANT_ADMIN read it.
import { ScrollView, View } from "react-native";
import type { AppError } from "@/shared/network/errors";
import { lagosTime, naira, qty } from "@/shared/format";
import { Badge, Banner, Button, Card, ChoiceButtons, EmptyState, Field, SectionHead, SkeletonList, StatCell, StatStrip, Text, TileCaption } from "@/shared/ui";
import { consignmentRefusal, noteRefusal, varianceWords, type CobDepot, type CobReconciliation, type StockistCob } from "../services/consignment-reply";

export type CobDay = "yesterday" | "today";
export type CobNote = { tone: "success" | "danger"; words: string };

export type CobViewProps = {
  view: StockistCob | null;
  error: AppError | null;
  loading: boolean;
  offline: boolean;
  day: CobDay;
  onDay: (d: CobDay) => void;
  running: boolean;
  runNote: CobNote | null;
  onRun: () => void;
  notes: Record<string, string>;
  busy: Record<string, boolean>;
  signNotes: Record<string, CobNote | undefined>;
  onNote: (reconciliationId: string, note: string) => void;
  onSignOff: (r: CobReconciliation) => void;
  onRefresh: () => void;
  testID?: string;
};

const DAYS = [
  { key: "yesterday", label: "Yesterday" },
  { key: "today", label: "Today so far" },
] as const;

function Figures({ r, tid }: { r: CobReconciliation; tid: string }) {
  const other = r.transfers_out_units + r.shrinkage_units;
  const credit = Number(r.credit_variance);
  return (
    <View style={{ gap: 8 }}>
      <StatStrip testID={`cob-stock-${tid}`}>
        <StatCell label="Opening" value={qty(String(r.opening_units))} testID={`cob-opening-${tid}`} />
        <StatCell label="Inbound" value={qty(String(r.inbound_units))} testID={`cob-inbound-${tid}`} />
        <StatCell label="Closing" value={qty(String(r.closing_units))} testID={`cob-closing-${tid}`} />
      </StatStrip>
      <TileCaption testID={`cob-outbound-${tid}`}>
        Net outbound {qty(String(r.net_outbound_units))} units: {qty(String(r.delivered_units))} delivered, {qty(String(r.in_transit_units))} out for delivery
        {other > 0 ? `, ${qty(String(other))} other (transfers and shrinkage)` : ""}. {qty(String(r.reserved_units))} held for orders at close.
      </TileCaption>
      <StatStrip testID={`cob-money-${tid}`}>
        <StatCell label="Stock out" value={naira(r.dispatched_value)} note="at order prices" testID={`cob-dispatched-${tid}`} />
        <StatCell label="Cleared" value={naira(r.cleared_credit)} note="by Finance" testID={`cob-cleared-${tid}`} />
      </StatStrip>
      <TileCaption testID={`cob-credit-${tid}`}>
        {`${qty(String(r.released_units))} units released by logistics. `}
        {credit === 0 ? "Every unit that left is matched by a cleared credit." : credit < 0 ? `Short ${naira(-credit)} of cleared credit.` : `${naira(credit)} more cleared than left.`}
        {Number(r.awaiting_dispatch_value) > 0 ? ` ${naira(r.awaiting_dispatch_value)} paid and released, not yet dispatched.` : ""}
        {Number(r.handling_fees) > 0 ? ` Handling fees earned ${naira(r.handling_fees)}.` : ""}
      </TileCaption>
      {r.shrinkage_units > 0 ? (
        <TileCaption testID={`cob-shrinkage-${tid}`}>
          Shrinkage {qty(String(r.shrinkage_units))} units ({naira(r.shrinkage_value)}); the SLA tolerance applies to each product.
        </TileCaption>
      ) : null}
    </View>
  );
}

function SignOff({ r, tid, p }: { r: CobReconciliation; tid: string; p: CobViewProps }) {
  if (r.signed_off_at) {
    return (
      <View style={{ gap: 4 }} testID={`cob-signed-${tid}`}>
        <TileCaption>
          Signed off {lagosTime(r.signed_off_at)}
          {r.signed_off_by ? ` by ${r.signed_off_by}` : ""}
        </TileCaption>
        {r.sign_off_note ? <Text variant="body">“{r.sign_off_note}”</Text> : null}
      </View>
    );
  }
  if (!r.can_sign_off) {
    return <TileCaption testID={`cob-open-${tid}`}>{r.provisional ? "Provisional: the business day is still open." : "Waiting for the logistics manager's sign-off."}</TileCaption>;
  }
  const note = p.notes[r.reconciliation_id] ?? "";
  const why = note ? noteRefusal(r.status, note) : null;
  const result = p.signNotes[r.reconciliation_id];
  return (
    <View style={{ gap: 8 }}>
      <Field
        label={r.status === "MATCHED" ? "Sign-off note (optional)" : "What explains the variance?"}
        hint={why ?? "Finance and the tenant admin read this note"}
        value={note}
        onChangeText={(s) => p.onNote(r.reconciliation_id, s)}
        maxLength={1000}
        multiline
        testID={`cob-note-${tid}`}
      />
      <Button
        label="Sign off this day"
        variant="secondary"
        onPress={() => p.onSignOff(r)}
        busy={!!p.busy[r.reconciliation_id]}
        disabled={p.offline || !!p.busy[r.reconciliation_id] || noteRefusal(r.status, note) !== null}
        testID={`cob-sign-${tid}`}
      />
      {result ? <Banner tone={result.tone} title={result.words} testID={`cob-sign-note-${tid}`} /> : null}
    </View>
  );
}

function DepotCob({ d, p }: { d: CobDepot; p: CobViewProps }) {
  const tid = d.warehouse_id.slice(0, 8);
  const r = d.reconciliation;
  return (
    <Card testID={`cob-depot-${tid}`}>
      <View style={{ gap: 8 }}>
        <View className="flex-row flex-wrap items-center justify-between" style={{ gap: 8 }}>
          <View style={{ flexShrink: 1, gap: 2 }}>
            <Text variant="heading">{d.name}</Text>
            {d.stockist ? <TileCaption>Stockist {d.stockist}</TileCaption> : null}
          </View>
          {r ? (
            <Badge
              tone={r.status === "MATCHED" ? "success" : "danger"}
              label={`${r.status === "MATCHED" ? "Matched" : "Variance"}${r.provisional ? " · provisional" : ""}`}
              testID={`cob-status-${tid}`}
            />
          ) : (
            <Badge tone="neutral" label="Not run" testID={`cob-status-${tid}`} />
          )}
        </View>
        {r ? (
          <>
            {r.variances.length > 0 ? (
              <View style={{ gap: 4 }} testID={`cob-variances-${tid}`}>
                {r.variances.map((v) => (
                  <View key={v} className="flex-row">
                    <Badge tone="danger" label={varianceWords(v)} />
                  </View>
                ))}
              </View>
            ) : null}
            <Figures r={r} tid={tid} />
            <TileCaption>Computed {lagosTime(r.computed_at)}</TileCaption>
            <SignOff r={r} tid={tid} p={p} />
          </>
        ) : (
          <TileCaption>No reconciliation for this day yet.</TileCaption>
        )}
      </View>
    </Card>
  );
}

export function CobView(p: CobViewProps) {
  const v = p.view;
  return (
    <ScrollView className="flex-1 bg-canvas" contentContainerStyle={{ padding: 16, paddingBottom: 24, gap: 16 }} keyboardShouldPersistTaps="handled" testID={p.testID ?? "stockist-cob"}>
      <View style={{ gap: 4 }}>
        <Text variant="title">Close of business</Text>
        <TileCaption>{"Each depot's consignment stock against logistics releases and Finance's cleared credits, per Lagos business day."}</TileCaption>
      </View>
      <ChoiceButtons options={DAYS} value={p.day} onChange={p.onDay} label="Business day" testIDPrefix="cob-day" direction="strip" />
      {p.offline ? <Banner tone="warning" title="Unavailable offline" message="The reconciliation needs a connection." testID="cob-offline" /> : null}
      {p.error && !p.offline ? (
        <Banner tone="danger" title={consignmentRefusal(p.error)} action={{ label: "Try again", onPress: p.onRefresh }} testID="cob-error" />
      ) : null}
      {p.loading && !v ? <SkeletonList rows={2} testID="cob-loading" /> : null}
      {v ? (
        <>
          <TileCaption testID="cob-date">Business day {v.business_date}</TileCaption>
          {v.can_run ? (
            <Button
              label={p.day === "today" ? "Reconcile today so far" : "Run the reconciliation"}
              variant="secondary"
              onPress={p.onRun}
              busy={p.running}
              disabled={p.offline || p.running}
              testID="cob-run"
            />
          ) : null}
          {p.runNote ? <Banner tone={p.runNote.tone} title={p.runNote.words} testID="cob-run-note" /> : null}
          {v.depots.length === 0 ? (
            <EmptyState title="No stockist depot" message="Depots appear here once a client service manager names a stockist." testID="cob-no-depot" />
          ) : (
            v.depots.map((d) => <DepotCob key={d.warehouse_id} d={d} p={p} />)
          )}
          {v.recent.length > 0 ? (
            <View style={{ gap: 8 }} testID="cob-recent">
              <SectionHead title="Last 14 days" />
              {v.recent.map((x) => (
                <TileCaption key={x.business_date}>
                  {x.business_date}: {x.variances === 0 ? "matched" : `${x.variances} with a variance`} · {x.signed_off} of {x.depots} signed off
                </TileCaption>
              ))}
            </View>
          ) : null}
        </>
      ) : null}
    </ScrollView>
  );
}
