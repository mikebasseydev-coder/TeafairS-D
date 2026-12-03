// The B4b Monvelo views, presentational: each takes a live read (or a
// gallery fixture shaped like one) and draws Bento tiles that own their
// state. Figures only: no shop, owner, phone or lender appears here
// (NDPA; A6 §16.2.2). Detail records open on tap in later slices (Spec C/D),
// on their own live reads.
import type { ReactNode } from "react";
import { ScrollView, View } from "react-native";
import { ROLE_LABEL } from "@/features/tenant";
import { Badge, BentoGrid, BentoTile, Card, ChoiceButtons, EmptyState, ListRow, Text, useTheme } from "@/shared/ui";
import { count, dayLabel, naira, percentFromBps, readAgo } from "../common/format";
import { OFFLINE, isMonveloOff, tileState, type LiveRead } from "../common/live-read";
import { STATUS_WORDS, openPipeline, type FieldView, type OversightView, type PortfolioView } from "../common/replies";

export const MONVELO_PERIODS = [
  { key: "7", label: "7 days" },
  { key: "30", label: "30 days" },
  { key: "90", label: "90 days" },
] as const;
export type MonveloPeriod = (typeof MONVELO_PERIODS)[number]["key"];

type Read<T> = Pick<LiveRead<T>, "view" | "error" | "loading" | "offline" | "receivedAt" | "refresh">;

// Words wrap on as many lines as they take, never an ellipsis (Redmi 14C,
// 360 dp, 2026-12-03); the Bento row grows to fit them.
const Caption = ({ children, testID }: { children: ReactNode; testID?: string }) => (
  <Text variant="caption" color="muted" testID={testID}>
    {children}
  </Text>
);

const Figure = ({ value }: { value: string }) => (
  <Text variant="display" tabular numberOfLines={1} adjustsFontSizeToFit>
    {value}
  </Text>
);

/** One line of a tile: words on the left (wrapping), the figure on the right, whole. */
function Row({ label, value, testID }: { label: string; value: string; testID?: string }) {
  return (
    <View className="flex-row items-center justify-between" style={{ gap: 8, minHeight: 24 }} testID={testID}>
      <Text variant="caption" color="muted" className="flex-1">
        {label}
      </Text>
      <Text variant="label" tabular className="shrink-0">
        {value}
      </Text>
    </View>
  );
}

/** A share as a bar with its words beside it; never colour alone. */
function ShareBar({ label, bps }: { label: string; bps: number }) {
  const { colors } = useTheme();
  return (
    <View style={{ gap: 4 }} accessible accessibilityLabel={`${label}: ${percentFromBps(bps)} of the exposure`}>
      <View className="flex-row justify-between" style={{ gap: 8 }}>
        <Text variant="caption" color="muted" className="flex-1">
          {label}
        </Text>
        <Text variant="caption" tabular className="shrink-0 font-semibold">
          {percentFromBps(bps)}
        </Text>
      </View>
      <View className="overflow-hidden rounded-full" style={{ height: 8, backgroundColor: colors.skeleton }}>
        <View style={{ width: `${Math.min(100, bps / 100)}%`, height: 8, backgroundColor: colors.action }} />
      </View>
    </View>
  );
}

/** Title, scope, the period buttons and the read line, shared by the three views. */
function Header<T>({
  title,
  scope,
  read,
  now,
  period,
  onPeriod,
  readOnly,
}: {
  title: string;
  scope: string;
  read: Read<T>;
  now: number;
  period?: MonveloPeriod;
  onPeriod?: (p: MonveloPeriod) => void;
  readOnly?: boolean;
}) {
  const line = read.offline ? OFFLINE : read.receivedAt ? readAgo(read.receivedAt, now) : read.loading ? "Loading…" : "";
  return (
    <View style={{ gap: 8 }}>
      <View style={{ gap: 2 }}>
        <Text variant="heading" accessibilityRole="header">
          {title}
        </Text>
        <Caption testID="monvelo-scope">{scope}</Caption>
      </View>
      {period && onPeriod ? (
        <ChoiceButtons options={MONVELO_PERIODS} value={period} onChange={onPeriod} label="Period" testIDPrefix="period" />
      ) : null}
      <View className="flex-row flex-wrap items-center justify-between" style={{ gap: 8 }}>
        <Text variant="caption" color="muted" testID="monvelo-read">
          {line}
        </Text>
        <View className="flex-row flex-wrap" style={{ gap: 8 }}>
          <Badge tone="brand" label="Live, not cached" testID="live-badge" />
          {readOnly ? <Badge tone="neutral" label="Read only" testID="read-only-badge" /> : null}
        </View>
      </View>
    </View>
  );
}

function Page({ testID, children }: { testID: string; children: ReactNode }) {
  return (
    <ScrollView testID={testID} className="flex-1 bg-canvas" contentContainerStyle={{ padding: 16, paddingBottom: 32 }}>
      <View style={{ width: "100%", maxWidth: 960, alignSelf: "center", gap: 16 }}>{children}</View>
    </ScrollView>
  );
}

/** The tenant has no Monvelo: the database's answer, not an error. */
function MonveloOff({ testID }: { testID: string }) {
  return (
    <Page testID={testID}>
      <EmptyState testID="monvelo-off" title="Monvelo is not switched on" message="This brand does not use Monvelo trade financing yet. Its figures will appear here once it does." />
    </Page>
  );
}

function PipelineRows({ rows }: { rows: NonNullable<PortfolioView["pipeline"]> }) {
  const open = openPipeline(rows);
  if (!open.length) return <Caption>No open requests.</Caption>;
  return (
    <View style={{ gap: 2 }}>
      {open.map((r) => (
        <Row key={r.status} label={`${STATUS_WORDS[r.status] ?? r.status} · ${count(r.count)}`} value={naira(r.principal)} testID={`pipeline-${r.status}`} />
      ))}
    </View>
  );
}

function PledgeRows({ rows }: { rows: NonNullable<PortfolioView["pledged"]> }) {
  if (!rows.length) return <Caption>No pledges for today or the next supply day.</Caption>;
  return (
    <View style={{ gap: 2 }}>
      {rows.map((p) => (
        <Row key={p.supply_date} label={`${dayLabel(p.supply_date)} · ${naira(p.remaining)} left`} value={naira(p.pledged)} />
      ))}
    </View>
  );
}

// ── the portfolio tiles: TM (territory), CSM and TENANT_ADMIN (tenant) ──
function PortfolioTiles({ read }: { read: Read<PortfolioView> }) {
  const v = read.view;
  const s = <V,>(x: V | null | undefined) => tileState(read, x);
  return (
    <BentoGrid testID="portfolio-bento">
      <BentoTile title="Open exposure" span="2x2" state={s(v?.exposure)} onRetry={read.refresh} testID="tile-exposure">
        {v?.exposure ? (
          <View style={{ gap: 8 }}>
            <Figure value={naira(v.exposure.total)} />
            <Caption>
              {count(v.exposure.financings)} financing{v.exposure.financings === 1 ? "" : "s"} carry exposure · refunds due count nothing
            </Caption>
            <Row label="Funded, awaiting delivery" value={naira(v.exposure.awaiting_delivery)} />
            <Row label="Delivered, repayment due" value={naira(v.exposure.delivered)} />
          </View>
        ) : null}
      </BentoTile>
      <BentoTile title="Overdue" span="1x1" state={s(v?.overdue)} onRetry={read.refresh} testID="tile-overdue">
        {v?.overdue ? (
          <>
            <Figure value={count(v.overdue.count)} />
            {v.overdue.count > 0 ? <Badge tone="warning" label={`${naira(v.overdue.outstanding)} owed`} /> : <Caption>nothing past due</Caption>}
          </>
        ) : null}
      </BentoTile>
      <BentoTile title="Refund due" span="1x1" state={s(v?.refund_due)} onRetry={read.refresh} testID="tile-refund">
        {v?.refund_due ? (
          <>
            <Figure value={count(v.refund_due.count)} />
            <Caption>{v.refund_due.count > 0 ? `${naira(v.refund_due.principal)} to return` : "none waiting"}</Caption>
          </>
        ) : null}
      </BentoTile>
      <BentoTile title="Open requests" span="2x1" state={s(v?.pipeline)} onRetry={read.refresh} testID="tile-pipeline">
        {v?.pipeline ? <PipelineRows rows={v.pipeline} /> : null}
      </BentoTile>
      <BentoTile title="This period" span="2x1" state={s(v?.window)} onRetry={read.refresh} testID="tile-period">
        {v?.window ? (
          <View style={{ gap: 2 }}>
            <Row label={`Raised · ${count(v.window.raised)}`} value={naira(v.window.raised_principal)} />
            <Row label={`Repaid · ${count(v.window.repaid_on_time)} on time, ${count(v.window.repaid_late)} late`} value={naira(v.window.repaid_principal)} />
            <Row label="Funded" value={count(v.window.funded)} />
          </View>
        ) : null}
      </BentoTile>
      <BentoTile title="Pledged funds" span="2x1" state={s(v?.pledged)} onRetry={read.refresh} testID="tile-pledged">
        {v?.pledged ? <PledgeRows rows={v.pledged} /> : null}
      </BentoTile>
      <BentoTile title="Lender concentration" span="2x1" state={s(v?.lenders)} onRetry={read.refresh} testID="tile-lenders">
        {v?.lenders ? (
          v.lenders.shares.length ? (
            <View style={{ gap: 6 }}>
              <Caption>
                {count(v.lenders.count)} lender{v.lenders.count === 1 ? "" : "s"} · names withheld
              </Caption>
              {v.lenders.shares.slice(0, 3).map((l) => (
                <ShareBar key={l.rank} label={`Lender ${l.rank}`} bps={l.share_bps} />
              ))}
            </View>
          ) : (
            <Caption>No lender carries exposure.</Caption>
          )
        ) : null}
      </BentoTile>
    </BentoGrid>
  );
}

export type PortfolioScreenViewProps = {
  read: Read<PortfolioView>;
  now: number;
  period: MonveloPeriod;
  onPeriod: (p: MonveloPeriod) => void;
  testID?: string;
};

/** CSM and TENANT_ADMIN: the tenant's book, read-only for the admin. */
export function PortfolioScreenView({ read, now, period, onPeriod, testID = "monvelo-portfolio" }: PortfolioScreenViewProps) {
  if (isMonveloOff(read.error)) return <MonveloOff testID={testID} />;
  const v = read.view;
  const terr = v?.territories ?? [];
  return (
    <Page testID={testID}>
      <Header
        title="Monvelo portfolio"
        scope={v?.scope?.label ? `${v.scope.label} · every territory` : "Every territory"}
        read={read}
        now={now}
        period={period}
        onPeriod={onPeriod}
        readOnly={v?.read_only ?? false}
      />
      <PortfolioTiles read={read} />
      {v?.territories && terr.length ? (
        <Card testID="card-territories">
          <Text variant="label" color="muted">
            Exposure by territory
          </Text>
          <View className="-mx-4 -mb-4">
            {terr.map((t) => (
              <ListRow
                wrap
                key={t.territory_id}
                testID={`territory-${t.territory_id}`}
                title={t.name}
                subtitle={`${count(t.open)} open${t.overdue ? ` · ${count(t.overdue)} overdue` : ""}`}
                meta={naira(t.exposure)}
              />
            ))}
          </View>
        </Card>
      ) : null}
    </Page>
  );
}

export type TmScreenViewProps = PortfolioScreenViewProps & { oversight: Read<OversightView> };

/** The TM: the territory's book, then the field agents' activity. */
export function TmScreenView({ read, oversight, now, period, onPeriod, testID = "monvelo-tm" }: TmScreenViewProps) {
  if (isMonveloOff(read.error)) return <MonveloOff testID={testID} />;
  const agents = oversight.view?.field_agents ?? null;
  const agentState = tileState(oversight, agents);
  return (
    <Page testID={testID}>
      <Header title="Monvelo oversight" scope={read.view?.scope?.label ? `${read.view.scope.label} territory` : "Your territory"} read={read} now={now} period={period} onPeriod={onPeriod} />
      <PortfolioTiles read={read} />
      <BentoGrid testID="oversight-bento">
        <BentoTile title="Field agents" span="2x2" state={agentState} onRetry={oversight.refresh} testID="tile-field-agents">
          {agents ? (
            agents.length ? (
              <View className="-mx-4 -mb-4">
                {agents.map((a) => (
                  <ListRow
                    wrap
                    key={a.profile_id}
                    testID={`agent-${a.profile_id}`}
                    title={a.full_name ?? "Unnamed agent"}
                    subtitle={`${ROLE_LABEL[a.role as keyof typeof ROLE_LABEL] ?? a.role} · ${count(a.shops_enrolled)} shops enrolled · ${count(a.holds_decided.allowed + a.holds_decided.declined)} holds decided`}
                    meta={`${count(a.financings_raised.total)} raised · ${naira(a.financings_raised.principal)}`}
                  />
                ))}
              </View>
            ) : (
              <Caption>No ZSA or ASA works in this territory yet.</Caption>
            )
          ) : null}
        </BentoTile>
      </BentoGrid>
    </Page>
  );
}

export type FieldScreenViewProps = { read: Read<FieldView>; now: number; testID?: string };

/** ZSA and ASA: their zone or area, today and the next supply day. */
export function FieldScreenView({ read, now, testID = "monvelo-field" }: FieldScreenViewProps) {
  if (isMonveloOff(read.error)) return <MonveloOff testID={testID} />;
  const v = read.view;
  const s = <V,>(x: V | null | undefined) => tileState(read, x);
  const scope = v?.role === "ZSA" ? "Your zone" : v?.role === "ASA" ? "Your area" : "Your beat";
  return (
    <Page testID={testID}>
      <Header title="Monvelo today" scope={v?.next_supply_date ? `${scope} · next supply ${dayLabel(v.next_supply_date)}, requests close 15:00 the day before` : scope} read={read} now={now} />
      <BentoGrid testID="field-bento">
        <BentoTile title="Holds to decide" span="1x1" state={s(v?.holds_awaiting_you)} onRetry={read.refresh} testID="tile-holds">
          {v?.holds_awaiting_you != null ? (
            <>
              <Figure value={count(v.holds_awaiting_you)} />
              {v.holds_awaiting_you > 0 ? <Badge tone="warning" label="15 min to decide" /> : <Caption>nothing held</Caption>}
            </>
          ) : null}
        </BentoTile>
        <BentoTile title="Shops enrolled" span="1x1" state={s(v?.shops)} onRetry={read.refresh} testID="tile-shops">
          {v?.shops ? (
            <>
              <Figure value={count(v.shops.enrolled)} />
              <Caption>
                {count(v.shops.paired)} paired · {count(v.shops.unpaired)} unpaired
              </Caption>
            </>
          ) : null}
        </BentoTile>
        <BentoTile title="Open requests" span="2x1" state={s(v?.pipeline)} onRetry={read.refresh} testID="tile-pipeline">
          {v?.pipeline ? <PipelineRows rows={v.pipeline} /> : null}
        </BentoTile>
        <BentoTile title="Pledged funds" span="2x1" state={s(v?.pledged)} onRetry={read.refresh} testID="tile-pledged">
          {v?.pledged ? <PledgeRows rows={v.pledged} /> : null}
        </BentoTile>
        <BentoTile title="Partners recruited" span="1x1" state={s(v?.my_recruits)} onRetry={read.refresh} testID="tile-recruits">
          {v?.my_recruits ? (
            <>
              <Figure value={count(v.my_recruits.total)} />
              <Caption>
                {count(v.my_recruits.active)} active · {count(v.my_recruits.pending)} pending
              </Caption>
            </>
          ) : null}
        </BentoTile>
        <BentoTile title="Nominations open" span="1x1" state={s(v?.nominations_open)} onRetry={read.refresh} testID="tile-nominations">
          {v?.nominations_open != null ? (
            <>
              <Figure value={count(v.nominations_open)} />
              <Caption>from shop owners</Caption>
            </>
          ) : null}
        </BentoTile>
        <BentoTile title="Pairings · 30 days" span="2x1" state={s(v?.my_pairings_30d)} onRetry={read.refresh} testID="tile-pairings">
          {v?.my_pairings_30d ? (
            <View style={{ gap: 2 }}>
              <Row label="Shops you paired" value={count(v.my_pairings_30d.paired)} />
              <Row label="Pairings you ended" value={count(v.my_pairings_30d.unpaired)} />
            </View>
          ) : null}
        </BentoTile>
      </BentoGrid>
    </Page>
  );
}
