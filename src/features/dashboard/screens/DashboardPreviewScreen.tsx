// The field-manager home, as a preview on fixture data (the B4 plan, §3).
// Adapted from a dark logistics dashboard reference: a KPI row with rings, a
// trend area chart and a recent list, re-laid for a phone in portrait on the
// Bento grid, in semantic tokens only, so it renders in all three themes.
// No RPC behind it yet; nothing here reads or writes data.
import { useState } from "react";
import { View, useWindowDimensions } from "react-native";
import { StatusBar } from "expo-status-bar";
import { Badge, BentoGrid, BentoTile, Card, Emblem, ListRow, Screen, Text, ThemeProvider, bentoColumns } from "@/shared/ui";
import { THEMES, type ThemeName } from "@/shared/tokens";
import { AreaTrend, TrendLegend } from "../components/AreaTrend";
import { IconDisc } from "../components/Glyph";
import { Segmented } from "../components/Segmented";
import { PipelineBar } from "../components/PipelineBar";
import { Ring } from "../components/Ring";
import { BUCKETS, FIXTURES, type Bucket } from "../fixtures";
import { count, deltaWords, naira } from "../format";

const READY = { status: "ready" } as const;

function Header() {
  return (
    <View className="flex-row items-center" style={{ gap: 12 }} testID="dashboard-header">
      <Emblem size={48} />
      <View className="flex-1">
        <Text variant="heading" accessibilityRole="header" numberOfLines={2}>
          Good morning, Adaeze
        </Text>
        <Text variant="caption" color="muted" numberOfLines={1}>
          Zonal sales manager · Ikeja zone · TEAFAIR
        </Text>
      </View>
      <IconDisc name="bell" size={44} />
    </View>
  );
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
      <Header />

      <View style={{ gap: 8 }}>
        <Segmented options={BUCKETS} value={bucket} onChange={setBucket} label="Period" testIDPrefix="bucket" />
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

        <BentoTile key="dispatch" title="Awaiting dispatch" state={READY} testID="tile-dispatch">
          <View className="flex-row items-center" style={{ gap: 8 }}>
            <IconDisc name="truck" size={32} />
            <Text variant="display" tabular>
              {count(d.awaitingDispatch.count)}
            </Text>
          </View>
          {d.awaitingDispatch.overdue > 0 ? <Badge tone="warning" label={`${d.awaitingDispatch.overdue} over 24 h`} /> : null}
        </BentoTile>

        <BentoTile key="pipeline" title="Order pipeline" span="2x1" state={READY} testID="tile-pipeline">
          <PipelineBar stages={d.pipeline} />
        </BentoTile>

        <BentoTile key="waiting" title="Waiting on you" state={READY} testID="tile-waiting">
          <View className="flex-row items-center" style={{ gap: 8 }}>
            <IconDisc name="check" size={32} />
            <Text variant="display" tabular>
              {count(d.waitingOnYou)}
            </Text>
          </View>
          <Text variant="caption" color="muted" numberOfLines={1}>
            approvals and reviews
          </Text>
        </BentoTile>

        <BentoTile key="lowstock" title="Low stock" state={READY} testID="tile-lowstock">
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
        <Text variant="label" color="muted">
          Sales trend · {meta.label}
        </Text>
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
        <Text variant="label" color="muted">
          Recent orders
        </Text>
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
        <Segmented options={THEME_OPTIONS} value={theme} onChange={onTheme} label="Preview theme" testIDPrefix="preview-theme" />
      </View>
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
    </ThemeProvider>
  );
}
