// The B4b Monvelo views, presentational: each takes a live read (or a
// gallery fixture shaped like one) and draws Bento tiles that own their
// state. Figures only: no shop, owner, phone or lender appears here
// (NDPA; A6 §16.2.2). Detail records open on tap in later slices (Spec C/D),
// on their own live reads.
import type { ReactNode } from "react";
import { ScrollView, View } from "react-native";
import { ROLE_LABEL } from "@/features/tenant";
import { Badge, BentoGrid, BentoTile, Card, ChoiceButtons, EmptyState, ListRow, ScreenHeader, SectionHead, ShareBar, TileCaption, TileFigure, TileRow } from "@/shared/ui";
import { count, dayLabel, naira, percentFromBps, readAgo } from "@/shared/format";
import { OFFLINE, isMonveloOff, tileState, type LiveRead } from "../common/live-read";
import { STATUS_WORDS, openPipeline, type FieldView, type OversightView, type PortfolioView } from "../common/replies";

export const MONVELO_PERIODS = [
  { key: "7", label: "7 days" },
  { key: "30", label: "30 days" },
  { key: "90", label: "90 days" },
] as const;
export type MonveloPeriod = (typeof MONVELO_PERIODS)[number]["key"];

type Read<T> = Pick<LiveRead<T>, "view" | "error" | "loading" | "offline" | "receivedAt" | "refresh">;





/** Title, scope, the period buttons and the read line, shared by the three views. */
function MonveloHeader<T>({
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
    <ScreenHeader
      title={title}
      subtitle={scope}
      subtitleTestID="monvelo-scope"
      pills={[
        read.offline ? { tone: "warning", label: "Offline", testID: "live-badge" } : { tone: "success", label: "Live, not cached", testID: "live-badge" },
        ...(readOnly ? [{ tone: "neutral" as const, label: "Read only", testID: "read-only-badge" }] : []),
      ]}
    >
      {period && onPeriod ? (
        <ChoiceButtons options={MONVELO_PERIODS} value={period} onChange={onPeriod} label="Period" testIDPrefix="period" direction="strip" bleed={16} />
      ) : null}
      <TileCaption testID="monvelo-read">{line}</TileCaption>
    </ScreenHeader>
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
  if (!open.length) return <TileCaption>No open requests.</TileCaption>;
  return (
    <View style={{ gap: 2 }}>
      {open.map((r) => (
        <TileRow key={r.status} label={`${STATUS_WORDS[r.status] ?? r.status} · ${count(r.count)}`} value={naira(r.principal)} testID={`pipeline-${r.status}`} />
      ))}
    </View>
  );
}

function PledgeRows({ rows }: { rows: NonNullable<PortfolioView["pledged"]> }) {
  if (!rows.length) return <TileCaption>No pledges for today or the next supply day.</TileCaption>;
  return (
    <View style={{ gap: 2 }}>
      {rows.map((p) => (
        <TileRow key={p.supply_date} label={`${dayLabel(p.supply_date)} · ${naira(p.remaining)} left`} value={naira(p.pledged)} />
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
            <TileFigure fit value={naira(v.exposure.total)} />
            <TileCaption>
              {count(v.exposure.financings)} financing{v.exposure.financings === 1 ? "" : "s"} carry exposure · refunds due count nothing
            </TileCaption>
            <TileRow label="Funded, awaiting delivery" value={naira(v.exposure.awaiting_delivery)} />
            <TileRow label="Delivered, repayment due" value={naira(v.exposure.delivered)} />
          </View>
        ) : null}
      </BentoTile>
      <BentoTile
        title="Overdue"
        span="1x1"
        state={s(v?.overdue)}
        onRetry={read.refresh}
        accent={v?.overdue && v.overdue.count > 0 ? "danger" : undefined}
        testID="tile-overdue"
      >
        {v?.overdue ? (
          <>
            <TileFigure fit value={count(v.overdue.count)} />
            {v.overdue.count > 0 ? <Badge tone="danger" label={`${naira(v.overdue.outstanding)} owed`} /> : <TileCaption>nothing past due</TileCaption>}
          </>
        ) : null}
      </BentoTile>
      <BentoTile
        title="Refund due"
        span="1x1"
        state={s(v?.refund_due)}
        onRetry={read.refresh}
        accent={v?.refund_due && v.refund_due.count > 0 ? "warning" : undefined}
        testID="tile-refund"
      >
        {v?.refund_due ? (
          <>
            <TileFigure fit value={count(v.refund_due.count)} />
            {v.refund_due.count > 0 ? <Badge tone="warning" label={`${naira(v.refund_due.principal)} to return`} /> : <TileCaption>none waiting</TileCaption>}
          </>
        ) : null}
      </BentoTile>
      <BentoTile
        title="Open requests"
        span="2x1"
        state={s(v?.pipeline)}
        onRetry={read.refresh}
        count={v?.pipeline ? openPipeline(v.pipeline).length : undefined}
        note="by status"
        testID="tile-pipeline"
      >
        {v?.pipeline ? <PipelineRows rows={v.pipeline} /> : null}
      </BentoTile>
      <BentoTile title="This period" span="2x1" state={s(v?.window)} onRetry={read.refresh} testID="tile-period">
        {v?.window ? (
          <View style={{ gap: 2 }}>
            <TileRow label={`Raised · ${count(v.window.raised)}`} value={naira(v.window.raised_principal)} />
            <TileRow label={`Repaid · ${count(v.window.repaid_on_time)} on time, ${count(v.window.repaid_late)} late`} value={naira(v.window.repaid_principal)} />
            <TileRow label="Funded" value={count(v.window.funded)} />
          </View>
        ) : null}
      </BentoTile>
      <BentoTile title="Pledged funds" span="2x1" state={s(v?.pledged)} onRetry={read.refresh} testID="tile-pledged">
        {v?.pledged ? <PledgeRows rows={v.pledged} /> : null}
      </BentoTile>
      <BentoTile
        title="Lender concentration"
        span="2x1"
        state={s(v?.lenders)}
        onRetry={read.refresh}
        count={v?.lenders?.count}
        note="names withheld"
        testID="tile-lenders"
      >
        {v?.lenders ? (
          v.lenders.shares.length ? (
            <View style={{ gap: 6 }}>
              <TileCaption>
                {count(v.lenders.count)} lender{v.lenders.count === 1 ? "" : "s"} · names withheld
              </TileCaption>
              {v.lenders.shares.slice(0, 3).map((l) => (
                <ShareBar key={l.rank} label={`Lender ${l.rank}`} fraction={l.share_bps / 10_000} valueText={percentFromBps(l.share_bps)} of="of the exposure" />
              ))}
            </View>
          ) : (
            <TileCaption>No lender carries exposure.</TileCaption>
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
      <MonveloHeader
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
          <SectionHead title="Exposure by territory" count={terr.length} testID="territories-head" />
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
      <MonveloHeader title="Monvelo oversight" scope={read.view?.scope?.label ? `${read.view.scope.label} territory` : "Your territory"} read={read} now={now} period={period} onPeriod={onPeriod} />
      <PortfolioTiles read={read} />
      <BentoGrid testID="oversight-bento">
        <BentoTile title="Field agents" span="2x2" state={agentState} onRetry={oversight.refresh} count={agents?.length} note="ZSA and ASA" testID="tile-field-agents">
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
              <TileCaption>No ZSA or ASA works in this territory yet.</TileCaption>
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
      <MonveloHeader title="Monvelo today" scope={v?.next_supply_date ? `${scope} · next supply ${dayLabel(v.next_supply_date)}, requests close 15:00 the day before` : scope} read={read} now={now} />
      <BentoGrid testID="field-bento">
        <BentoTile
          title="Holds to decide"
          span="1x1"
          state={s(v?.holds_awaiting_you)}
          onRetry={read.refresh}
          accent={v?.holds_awaiting_you ? "warning" : undefined}
          testID="tile-holds"
        >
          {v?.holds_awaiting_you != null ? (
            <>
              <TileFigure fit value={count(v.holds_awaiting_you)} />
              {v.holds_awaiting_you > 0 ? <Badge tone="warning" label="15 min to decide" /> : <TileCaption>nothing held</TileCaption>}
            </>
          ) : null}
        </BentoTile>
        <BentoTile title="Shops enrolled" span="1x1" state={s(v?.shops)} onRetry={read.refresh} testID="tile-shops">
          {v?.shops ? (
            <>
              <TileFigure fit value={count(v.shops.enrolled)} />
              <TileCaption>
                {count(v.shops.paired)} paired · {count(v.shops.unpaired)} unpaired
              </TileCaption>
            </>
          ) : null}
        </BentoTile>
        <BentoTile
          title="Open requests"
          span="2x1"
          state={s(v?.pipeline)}
          onRetry={read.refresh}
          count={v?.pipeline ? openPipeline(v.pipeline).length : undefined}
          note="by status"
          testID="tile-pipeline"
        >
          {v?.pipeline ? <PipelineRows rows={v.pipeline} /> : null}
        </BentoTile>
        <BentoTile title="Pledged funds" span="2x1" state={s(v?.pledged)} onRetry={read.refresh} testID="tile-pledged">
          {v?.pledged ? <PledgeRows rows={v.pledged} /> : null}
        </BentoTile>
        <BentoTile title="Partners recruited" span="1x1" state={s(v?.my_recruits)} onRetry={read.refresh} testID="tile-recruits">
          {v?.my_recruits ? (
            <>
              <TileFigure fit value={count(v.my_recruits.total)} />
              <TileCaption>
                {count(v.my_recruits.active)} active · {count(v.my_recruits.pending)} pending
              </TileCaption>
            </>
          ) : null}
        </BentoTile>
        <BentoTile title="Nominations open" span="1x1" state={s(v?.nominations_open)} onRetry={read.refresh} testID="tile-nominations">
          {v?.nominations_open != null ? (
            <>
              <TileFigure fit value={count(v.nominations_open)} />
              <TileCaption>from shop owners</TileCaption>
            </>
          ) : null}
        </BentoTile>
        <BentoTile title="Pairings · 30 days" span="2x1" state={s(v?.my_pairings_30d)} onRetry={read.refresh} testID="tile-pairings">
          {v?.my_pairings_30d ? (
            <View style={{ gap: 2 }}>
              <TileRow label="Shops you paired" value={count(v.my_pairings_30d.paired)} />
              <TileRow label="Pairings you ended" value={count(v.my_pairings_30d.unpaired)} />
            </View>
          ) : null}
        </BentoTile>
      </BentoGrid>
    </Page>
  );
}
