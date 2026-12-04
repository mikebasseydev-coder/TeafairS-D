// This period as a filled area in the action colour, the previous period as a
// dashed info line: told apart by fill and dash as well as colour, and named
// in the legend. Smooth curves through the points (Catmull-Rom to Bezier).
import { useState } from "react";
import { View } from "react-native";
import Svg, { Defs, Line, LinearGradient, Path, Stop } from "react-native-svg";
import { Text } from "./Text";
import { useTheme } from "./theme";

type Pt = [number, number];

export function smoothPath(pts: Pt[]): string {
  if (pts.length === 0) return "";
  let d = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] ?? pts[i];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[i + 2] ?? p2;
    const c1: Pt = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2: Pt = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += ` C${c1[0]},${c1[1]} ${c2[0]},${c2[1]} ${p2[0]},${p2[1]}`;
  }
  return d;
}

export function AreaTrend({
  current,
  previous,
  ticks,
  height = 120,
  label,
}: {
  current: number[];
  previous: number[];
  ticks: string[];
  height?: number;
  label: string;
}) {
  const { colors, tones } = useTheme();
  const [width, setWidth] = useState(0);
  const max = Math.max(1, ...current, ...previous) * 1.1;
  const pad = 4;
  const toPts = (s: number[]): Pt[] =>
    s.map((v, i) => [pad + (i * (width - 2 * pad)) / Math.max(1, s.length - 1), pad + (height - 2 * pad) * (1 - v / max)]);
  const cur = toPts(current);
  const line = smoothPath(cur);
  const area = cur.length ? `${line} L${cur[cur.length - 1][0]},${height} L${cur[0][0]},${height} Z` : "";

  return (
    <View style={{ gap: 6 }}>
      <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)} style={{ height }} accessible accessibilityRole="image" accessibilityLabel={label}>
        {width > 0 ? (
          <Svg width={width} height={height}>
            <Defs>
              <LinearGradient id="trend-area" x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor={colors.action} stopOpacity={0.45} />
                <Stop offset="1" stopColor={colors.action} stopOpacity={0} />
              </LinearGradient>
            </Defs>
            {[0.25, 0.5, 0.75].map((f) => (
              <Line key={f} x1={0} x2={width} y1={height * f} y2={height * f} stroke={colors.hairline} strokeOpacity={0.35} strokeDasharray="4 6" />
            ))}
            <Path d={area} fill="url(#trend-area)" />
            <Path d={smoothPath(toPts(previous))} stroke={tones.info.mark} strokeWidth={2} strokeDasharray="6 5" fill="none" />
            <Path d={line} stroke={colors.action} strokeWidth={2.5} fill="none" />
          </Svg>
        ) : null}
      </View>
      <View className="flex-row justify-between" importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        {ticks.map((t) => (
          <Text key={t} variant="caption" color="muted">
            {t}
          </Text>
        ))}
      </View>
    </View>
  );
}

/** The legend: a swatch shaped like each series (solid, dashed) and its name. */
export function TrendLegend({ previousLabel }: { previousLabel: string }) {
  const { colors, tones } = useTheme();
  return (
    <View className="flex-row flex-wrap" style={{ gap: 12 }}>
      <View className="flex-row items-center" style={{ gap: 6 }}>
        <Svg width={16} height={4}>
          <Line x1={0} x2={16} y1={2} y2={2} stroke={colors.action} strokeWidth={3} />
        </Svg>
        <Text variant="caption" color="muted">
          This period
        </Text>
      </View>
      <View className="flex-row items-center" style={{ gap: 6 }}>
        <Svg width={16} height={4}>
          <Line x1={0} x2={16} y1={2} y2={2} stroke={tones.info.mark} strokeWidth={2} strokeDasharray="4 3" />
        </Svg>
        <Text variant="caption" color="muted">
          {previousLabel}
        </Text>
      </View>
    </View>
  );
}
