// The live field-manager home (B4a, user 2026-12-03; B8a: DSM, not DSA): ZSM, TM, ASM and DSM,
// and the same figures read-only for CSM and TENANT_ADMIN. One gateway read
// (`dashboard-read`, 60 s cache) feeds every tile; each tile owns its loading,
// empty and error state, so a slice missing from the reply fails that tile
// alone (Q2). The payload holds no buyer contact and nothing from Monvelo;
// phone numbers belong on the live order detail.
import { useState, type ReactNode } from "react";
import { ScrollView, View, useWindowDimensions } from "react-native";
import { ROLE_LABEL, useActiveMembership } from "@/features/tenant";
import type { AppError } from "@/shared/network/errors";
import {
  AreaTrend,
  Badge,
  BentoGrid,
  BentoTile,
  Button,
  Card,
  ChoiceButtons,
  IconDisc,
  ListRow,
  ScreenHeader,
  SectionHead,
  Text,
  TileCaption,
  TileFigure,
  TrendLegend,
  bentoColumns,
  useNow,
  type TileState,
} from "@/shared/ui";
import { PipelineBar } from "../components/PipelineBar";
import { count, deltaWords, naira, updatedAgo } from "@/shared/format";
import { greetingFor } from "../greeting";
import { useDashboard } from "../hooks/use-dashboard";
import { DASHBOARD_BUCKETS, deltaPct, type Bucket, type DashboardView } from "../services/dashboard-reply";
import { BUCKET_COPY, activeCount, pipelineStages, tileLayout, trend, waitingWords, type TileKey } from "../services/dashboard-view";

const PERIODS = DASHBOARD_BUCKETS.map((b) => ({ key: b, label: BUCKET_COPY[b].label }));
const OFFLINE = "Unavailable offline";
const RECONNECTING = "Can't reach the server. Trying again…";
const MISSING = "This figure is missing from the reply.";

function errorWords(e: AppError): string {
  return e.code === "NETWORK" ? OFFLINE : e.message;
}

/** One tile's state from the whole read and its own slice. Offline wins: no figure shows. */
function stateOf<T>(view: DashboardView | null, value: T | null | undefined, loading: boolean, error: AppError | null, offline: boolean): TileState {
  if (offline) return { status: "offline" };
  if (value != null) return loading ? { status: "loading", hasData: true } : { status: "ready" };
  if (loading) return { status: "loading", hasData: false };
  if (error) return { status: "error", message: errorWords(error) };
  return view ? { status: "error", message: MISSING } : { status: "loading", hasData: false };
}



export type DashboardHomeScreenProps = {
  /** The read-only summary (CSM, TENANT_ADMIN): no actions, and TeafairWeb for the work. */
  readOnly?: boolean;
  onOpenWeb?: () => void;
  /** The route's tab id (tab-home, tab-summary), as every shell tab carries. */
  testID?: string;
};

export function DashboardHomeScreen({ readOnly = false, onOpenWeb, testID = "dashboard-home" }: DashboardHomeScreenProps) {
  const [bucket, setBucket] = useState<Bucket>("today");
  const { entry, refresh, deviceOffline } = useDashboard(bucket);
  const membership = useActiveMembership();
  const now = useNow();
  const { width } = useWindowDimensions();

  const error = entry?.error ?? null;
  // the device's own state, or a request that could not reach the server
  const offline = deviceOffline || error?.code === "NETWORK";
  // online, but the server is out of reach: said apart, and tried again every few seconds (use-dashboard)
  const reconnecting = offline && !deviceOffline;
  const view = offline ? null : (entry?.view ?? null);
  const loading = !offline && (!entry || entry.loading);
  const copy = BUCKET_COPY[bucket];
  const columns = bentoColumns(width) === 4 ? 4 : 2;
  const roleLabel = membership ? ROLE_LABEL[membership.role] : null;
  const context = [roleLabel, ...(view?.scope.labels ?? []), membership?.name].filter(Boolean).join(" · ");

  const tile = (key: TileKey, span: Parameters<typeof BentoTile>[0]["span"]): ReactNode => {
    switch (key) {
      case "sales": {
        const s = view?.sales;
        const d = s ? deltaPct(s.total, s.previous_total) : null;
        return (
          <BentoTile key={key} title="Sales" span={span} state={stateOf(view, s, loading, error, offline)} onRetry={refresh} testID="tile-sales">
            {s ? (
              <View className="flex-row items-center" style={{ gap: 12 }}>
                <IconDisc name="box" />
                <View className="flex-1">
                  <Text variant="display" tabular numberOfLines={1} adjustsFontSizeToFit>
                    {naira(s.total)}
                  </Text>
                  <TileCaption>
                    {count(s.orders)} orders · {d === null ? `nothing ${copy.previous} to compare` : deltaWords(d, copy.previous)}
                  </TileCaption>
                </View>
              </View>
            ) : null}
          </BentoTile>
        );
      }
      case "pipeline": {
        const p = view?.pipeline;
        return (
          <BentoTile key={key} title="Order pipeline" span={span} state={stateOf(view, p, loading, error, offline)} onRetry={refresh} testID="tile-pipeline">
            {p ? <PipelineBar stages={pipelineStages(p)} /> : null}
          </BentoTile>
        );
      }
      case "dispatch": {
        const a = view?.awaitingDispatch;
        return (
          <BentoTile
            key={key}
            title="Awaiting dispatch"
            span={span}
            state={stateOf(view, a, loading, error, offline)}
            onRetry={refresh}
            accent={a && a.overdue > 0 ? "danger" : undefined}
            testID="tile-dispatch"
          >
            {a ? (
              <>
                <TileFigure fit leading={<IconDisc name="truck" size={32} />} value={count(a.count)} />
                {a.overdue > 0 ? <Badge tone="danger" label={`${a.overdue} over 24 h`} /> : <TileCaption>paid, not yet sent</TileCaption>}
              </>
            ) : null}
          </BentoTile>
        );
      }
      case "waiting": {
        const w = view?.waitingOnYou;
        return (
          <BentoTile
            key={key}
            title="Waiting on you"
            span={span}
            state={stateOf(view, w, loading, error, offline)}
            onRetry={refresh}
            accent={w && w.total > 0 ? "warning" : undefined}
            testID="tile-waiting"
          >
            {w ? (
              <>
                <TileFigure fit leading={<IconDisc name="check" size={32} />} value={count(w.total)} />
                {w.total > 0 ? <Badge tone="warning" label="Needs your decision" /> : null}
                <TileCaption>{waitingWords(w)}</TileCaption>
              </>
            ) : null}
          </BentoTile>
        );
      }
      case "lowstock": {
        const l = view?.lowStock;
        return (
          <BentoTile
            key={key}
            title="Low stock"
            span={span}
            state={stateOf(view, l, loading, error, offline)}
            onRetry={refresh}
            accent={l && l.count > 0 ? "warning" : undefined}
            testID="tile-lowstock"
          >
            {l ? (
              <>
                <TileFigure fit value={count(l.count)} />
                {l.count > 0 ? <Badge tone="warning" label="Under 1 carton" /> : <TileCaption>every product above a carton</TileCaption>}
              </>
            ) : null}
          </BentoTile>
        );
      }
      case "tickets": {
        const t = view?.tickets;
        return (
          <BentoTile key={key} title="Open tickets" span={span} state={stateOf(view, t, loading, error, offline)} onRetry={refresh} testID="tile-tickets">
            {t ? (
              <>
                <TileFigure fit leading={<IconDisc name="ticket" size={32} />} value={count(t.open + t.in_progress)} />
                <TileCaption>
                  {t.open} open · {t.in_progress} in progress
                </TileCaption>
              </>
            ) : null}
          </BentoTile>
        );
      }
      case "team": {
        const t = view?.team;
        return (
          <BentoTile key={key} title="Team" span={span} state={stateOf(view, t, loading, error, offline)} onRetry={refresh} testID="tile-team">
            {t ? (
              <>
                <TileFigure fit leading={<IconDisc name="people" size={32} />} value={count(activeCount(t.active_by_role))} />
                <TileCaption>
                  {t.field_reps.booking} of {t.field_reps.total} field reps booked · {t.invited} invited
                </TileCaption>
              </>
            ) : null}
          </BentoTile>
        );
      }
    }
  };

  const t = view?.sales ? trend(view.sales, bucket) : null;
  const reps = view?.team?.reps ?? [];

  return (
    <ScrollView testID={testID} className="flex-1 bg-canvas" contentContainerStyle={{ padding: 16, paddingBottom: 32, gap: 16 }}>
      <View style={{ width: "100%", maxWidth: 960, alignSelf: "center", gap: 16 }}>
        <ScreenHeader
          title={greetingFor()}
          titleTestID="dashboard-greeting"
          subtitle={context}
          subtitleTestID="dashboard-context"
          pills={[
            offline
              ? { tone: "warning", label: reconnecting ? "Reconnecting" : "Offline", testID: "dashboard-status" }
              : { tone: "success", label: "Online", testID: "dashboard-status" },
            ...(readOnly ? [{ tone: "neutral" as const, label: "Read only", testID: "read-only-badge" }] : []),
          ]}
          testID="dashboard-header"
        >
          <ChoiceButtons options={PERIODS} value={bucket} onChange={setBucket} label="Period" testIDPrefix="bucket" direction="strip" bleed={16} />
          <Text variant="caption" color="muted" testID="dashboard-updated">
            {reconnecting ? RECONNECTING : offline ? OFFLINE : view ? updatedAgo(view.generatedAt, now) : loading ? "Loading…" : ""}
          </Text>
        </ScreenHeader>

        <BentoGrid testID="dashboard-bento">{tileLayout(readOnly, columns).map((l) => tile(l.key, l.span))}</BentoGrid>

        {t ? (
          <Card testID="card-trend">
            <SectionHead title="Sales so far" note={copy.label} testID="trend-head" />
            <TrendLegend previousLabel={copy.previous[0].toUpperCase() + copy.previous.slice(1)} />
            <AreaTrend
              current={t.current}
              previous={t.previous}
              ticks={t.ticks}
              height={160}
              label={`Sales so far, ${copy.label}: ${naira(view!.sales!.total)} against ${naira(view!.sales!.previous_total)} ${copy.previous}`}
            />
          </Card>
        ) : null}

        {view?.team ? (
          <Card testID="card-reps">
            <SectionHead title="Sales booked by field reps" count={reps.length} note={copy.label} testID="reps-head" />
            {reps.length ? (
              <View className="-mx-4 -mb-4">
                {reps.map((r) => (
                  <ListRow
                    key={r.profile_id}
                    testID={`rep-${r.profile_id}`}
                    title={r.full_name ?? "Unnamed rep"}
                    subtitle={`${ROLE_LABEL[r.role as keyof typeof ROLE_LABEL] ?? r.role} · ${count(r.orders)} order${r.orders === 1 ? "" : "s"}`}
                    meta={naira(r.booked)}
                  />
                ))}
              </View>
            ) : (
              <Text color="muted">No field reps in your scope yet.</Text>
            )}
          </Card>
        ) : null}

        {readOnly ? (
          <Card testID="card-web">
            <Text variant="heading">Your work is in TeafairWeb</Text>
            <Text color="muted">Brand administration, client service and reports are done in TeafairWeb. This app shows the figures and keeps your account, PIN and theme.</Text>
            {onOpenWeb ? <Button label="Open TeafairWeb" arrow onPress={onOpenWeb} testID="open-web" /> : null}
          </Card>
        ) : null}
      </View>
    </ScrollView>
  );
}
