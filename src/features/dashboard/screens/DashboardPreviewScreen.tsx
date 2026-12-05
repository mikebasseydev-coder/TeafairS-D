// The field-manager home, as a preview on fixture data (the B4 plan, §3).
// Adapted from a dark logistics dashboard reference: a KPI row with rings, a
// trend area chart and a recent list, re-laid for a phone in portrait on the
// Bento grid, in semantic tokens only, so it renders in all three themes.
// No RPC behind it yet; nothing here reads or writes data.
import { useEffect, useState } from "react";
import { View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import {
  AreaTrend,
  Badge,
  BentoGrid,
  BentoTile,
  Card,
  ChoiceButtons,
  Emblem,
  IconDisc,
  ListRow,
  Ring,
  Screen,
  Text,
  ThemeProvider,
  TrendLegend,
  bentoColumns,
  SectionHead,
} from "@/shared/ui";
import { THEMES, type ThemeName } from "@/shared/tokens";
import { PipelineBar } from "../components/PipelineBar";
import { BUCKETS, FIXTURES, type Bucket } from "../fixtures";
import { count, deltaWords, naira } from "@/shared/format";
import { greetingFor } from "../greeting";

const READY = { status: "ready" } as const;

/** Extra scroll room below the last control, on top of Screen's insets.bottom + 24. */
const BOTTOM_CLEARANCE = 56;

/** The Lagos greeting, re-read each minute so it turns over while the screen is open. */
function useGreeting(): string {
  const [g, setG] = useState(() => greetingFor());
  useEffect(() => {
    const id = setInterval(() => setG(greetingFor()), 60_000);
    return () => clearInterval(id);
  }, []);
  return g;
}

function GreetingHeader() {
  const greeting = useGreeting();
  return (
    <View className="flex-row items-center" style={{ gap: 12 }} testID="dashboard-header">
      <Emblem size={48} />
      <View className="flex-1" style={{ gap: 2 }}>
        <Text variant="heading" accessibilityRole="header" numberOfLines={2} testID="dashboard-greeting">
          {greeting}, Adaeze
        </Text>
        {/* wraps to a second line on a 360 dp phone instead of cutting the tenant */}
        <Text variant="caption" color="muted" numberOfLines={2} testID="dashboard-context">
          Zonal sales manager · Ikeja zone · Teafair
        </Text>
      </View>
      <IconDisc name="bell" size={44} />
    </View>
  );
}

/**
 * A solid canvas band over the status bar. Screen pads its content below the
 * top inset, but scrolled content still passes under the clock and battery
 * icons; this band covers that strip in every theme.
 */
function StatusBarCap() {
  const { top } = useSafeAreaInsets();
  if (top <= 0) return null;
  return <View pointerEvents="none" className="absolute left-0 right-0 top-0 bg-canvas" style={{ height: top, zIndex: 1 }} testID="status-bar-cap" />;
}

const THEME_OPTIONS = THEMES.map((t) => ({ key: t, label: t[0].toUpperCase() + t.slice(1) }));

function Dashboard({ theme, onTheme }: { theme: ThemeName; onTheme: (t: ThemeName) => void }) {
  const [bucket, setBucket] = useState<Bucket>("7d");
  const { width } = useWindowDimensions();
  // 10 cells fill 2 columns evenly; on 4 columns the last two 1x1 tiles widen
  // to 2x1, so the bottom row is full (12 cells).
  const wide = bentoColumns(width) === 4;
  const d = FIXTURES[bucket];
  const meta = BUCKETS.find((b) => b.key === bucket)!;
  const deliveredShare = d.delivered.of ? d.delivered.count / d.delivered.of : 0;

  return (
    <Screen testID="dashboard">
      <StatusBar style={theme === "dark" ? "light" : "dark"} />
      <GreetingHeader />

      <View style={{ gap: 8 }}>
        <ChoiceButtons options={BUCKETS} value={bucket} onChange={setBucket} label="Period" testIDPrefix="bucket" direction="strip" bleed={16} />
        <View className="flex-row items-center justify-between">
          <Text variant="caption" color="muted">
            Updated 40 s ago
          </Text>
          <Badge tone="neutral" label="Preview data" testID="preview-badge" />
        </View>
      </View>

      <BentoGrid testID="dashboard-bento">
        <BentoTile key="sales" title="Sales" span="2x1" state={READY} testID="tile-sales">
          <View className="flex-row items-center" style={{ gap: 12 }}>
            <IconDisc name="box" />
            <View className="flex-1">
              <Text variant="display" tabular numberOfLines={1} adjustsFontSizeToFit>
                {naira(d.sales.total)}
              </Text>
              <Text variant="caption" color="muted" numberOfLines={1}>
                {count(d.sales.orders)} orders · {deltaWords(d.sales.deltaPct, meta.previous)}
              </Text>
            </View>
          </View>
        </BentoTile>

        <BentoTile key="delivered" title="Delivered" state={READY} testID="tile-delivered">
          <View className="flex-row items-center justify-between" style={{ gap: 8 }}>
            <View className="flex-1">
              <Text variant="display" tabular numberOfLines={1} adjustsFontSizeToFit>
                {count(d.delivered.count)}
              </Text>
              <Text variant="caption" color="muted" numberOfLines={1}>
                of {count(d.delivered.of)}
              </Text>
            </View>
            <Ring value={deliveredShare} size={48} label={`${Math.round(deliveredShare * 100)}% of orders delivered`} />
          </View>
        </BentoTile>

        <BentoTile key="dispatch" title="Awaiting dispatch" state={READY} accent={d.awaitingDispatch.overdue > 0 ? "danger" : undefined} testID="tile-dispatch">
          <View className="flex-row items-center" style={{ gap: 8 }}>
            <IconDisc name="truck" size={32} />
            <Text variant="display" tabular>
              {count(d.awaitingDispatch.count)}
            </Text>
          </View>
          {d.awaitingDispatch.overdue > 0 ? <Badge tone="danger" label={`${d.awaitingDispatch.overdue} over 24 h`} /> : null}
        </BentoTile>

        <BentoTile key="pipeline" title="Order pipeline" span="2x1" state={READY} testID="tile-pipeline">
          <PipelineBar stages={d.pipeline} />
        </BentoTile>

        <BentoTile key="waiting" title="Waiting on you" state={READY} accent={d.waitingOnYou > 0 ? "warning" : undefined} testID="tile-waiting">
          <View className="flex-row items-center" style={{ gap: 8 }}>
            <IconDisc name="check" size={32} />
            <Text variant="display" tabular>
              {count(d.waitingOnYou)}
            </Text>
          </View>
          {d.waitingOnYou > 0 ? <Badge tone="warning" label="Needs your decision" /> : null}
          <Text variant="caption" color="muted">
            approvals and reviews
          </Text>
        </BentoTile>

        <BentoTile key="lowstock" title="Low stock" state={READY} accent={d.lowStock > 0 ? "warning" : undefined} testID="tile-lowstock">
          <Text variant="display" tabular>
            {count(d.lowStock)}
          </Text>
          {d.lowStock > 0 ? <Badge tone="warning" label="Under 1 carton" /> : null}
        </BentoTile>

        <BentoTile key="tickets" title="Open tickets" span={wide ? "2x1" : "1x1"} state={READY} testID="tile-tickets">
          <View className="flex-row items-center" style={{ gap: 8 }}>
            <IconDisc name="ticket" size={32} />
            <Text variant="display" tabular>
              {count(d.openTickets)}
            </Text>
          </View>
        </BentoTile>

        <BentoTile key="team" title="Team" span={wide ? "2x1" : "1x1"} state={READY} testID="tile-team">
          <View className="flex-row items-center" style={{ gap: 8 }}>
            <IconDisc name="people" size={32} />
            <Text variant="display" tabular>
              {count(d.team.active)}
            </Text>
          </View>
          <Text variant="caption" color="muted" numberOfLines={1}>
            {d.team.invited} invitations pending
          </Text>
        </BentoTile>
      </BentoGrid>

      <Card testID="card-trend">
        <SectionHead title="Sales trend" note={meta.label} testID="trend-head" />
        <TrendLegend previousLabel={meta.previous[0].toUpperCase() + meta.previous.slice(1)} />
        <AreaTrend
          current={d.sales.current}
          previous={d.sales.previous}
          ticks={d.sales.ticks}
          height={160}
          label={`Sales trend, ${meta.label}: ${naira(d.sales.total)}, ${deltaWords(d.sales.deltaPct, meta.previous)}`}
        />
      </Card>

      <Card testID="card-recent">
        <SectionHead title="Recent orders" count={d.recent.length} testID="recent-head" />
        <View className="-mx-4 -mb-4">
          {d.recent.map((o) => (
            <ListRow key={o.ref} title={o.ref} subtitle={o.area} meta={naira(o.amount)} badge={o.status} />
          ))}
        </View>
      </Card>

      <View style={{ gap: 8 }} testID="preview-theme-switcher">
        <Text variant="label" color="muted">
          Preview theme (not saved)
        </Text>
        <ChoiceButtons options={THEME_OPTIONS} value={theme} onChange={onTheme} label="Preview theme" testIDPrefix="preview-theme" />
      </View>
      {/* Screen already pads insets.bottom + 24; this extra run lets the last
          control scroll clear of the gesture bar and floating overlays (the
          dev-build warning badge sits ~48 dp above the bottom edge). */}
      <View style={{ height: BOTTOM_CLEARANCE }} testID="dashboard-bottom-clearance" />
    </Screen>
  );
}

/**
 * `initialTheme` is the app's active theme (or ?theme=). The switcher changes
 * this preview only; it never saves a choice (that is the account sheet's).
 */
export function DashboardPreviewScreen({ initialTheme }: { initialTheme: ThemeName }) {
  const [theme, setTheme] = useState<ThemeName>(initialTheme);
  return (
    <ThemeProvider theme={theme} testID="dashboard-theme">
      <Dashboard theme={theme} onTheme={setTheme} />
      <StatusBarCap />
    </ThemeProvider>
  );
}
