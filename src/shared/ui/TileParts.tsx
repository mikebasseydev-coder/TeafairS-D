// The words, figures and rows inside a Bento tile (Spec B §4; the 2026-12-04
// audit): the dashboard, field, restock and Monvelo screens each drew their
// own until then. Words wrap on as many lines as they take, never an ellipsis
// (Redmi 14C, 360 dp, 2026-12-03); the Bento row grows to fit them.
import type { ReactNode } from "react";
import { View } from "react-native";
import { Text } from "./Text";
import { useTheme } from "./theme";

/** A tile's supporting words: muted, wrapping. */
export function TileCaption({ children, testID }: { children: ReactNode; testID?: string }) {
  return (
    <Text variant="caption" color="muted" testID={testID}>
      {children}
    </Text>
  );
}

export type TileFigureProps = {
  value: string;
  testID?: string;
  /** Shrinks the figure to one line rather than wrap it (a ledger figure never breaks mid-number). */
  fit?: boolean;
  /** Something before the figure, such as an IconDisc. */
  leading?: ReactNode;
};

/** A tile's headline figure, in tabular digits. */
export function TileFigure({ value, testID, fit = false, leading }: TileFigureProps) {
  const figure = (
    <Text variant="display" tabular testID={testID} {...(fit ? { numberOfLines: 1, adjustsFontSizeToFit: true } : null)}>
      {value}
    </Text>
  );
  if (!leading) return figure;
  return (
    <View className="flex-row items-center" style={{ gap: 8 }}>
      {leading}
      {figure}
    </View>
  );
}

/** One line of figures: words on the left (wrapping), the figure on the right, whole. */
export function TileRow({ label, value, testID }: { label: string; value: string; testID?: string }) {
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

export type TileListRowProps = { left: ReactNode; right?: ReactNode; sub?: string; testID?: string };

/** One entry of a tile's list, ruled above: words on the left (they wrap), a figure kept whole on the right. */
export function TileListRow({ left, right, sub, testID }: TileListRowProps) {
  return (
    <View style={{ gap: 2 }} testID={testID}>
      {/* a rule of its own: a border-t class draws a full box on Android */}
      <View className="bg-hairline" style={{ height: 1, marginBottom: 6 }} />
      <View className="flex-row items-start" style={{ gap: 8 }}>
        <View className="flex-1" style={{ minWidth: 0 }}>
          {typeof left === "string" ? <Text variant="label">{left}</Text> : left}
        </View>
        {right != null ? <View style={{ flexShrink: 0 }}>{right}</View> : null}
      </View>
      {sub ? <TileCaption>{sub}</TileCaption> : null}
    </View>
  );
}

export type ShareBarProps = {
  label: string;
  /** The share, 0 to 1. */
  fraction: number;
  /** The share in words beside the bar, e.g. "83%". */
  valueText: string;
  /** What the share is of, for screen readers: "of the exposure". */
  of: string;
};

/** A share as a bar with its words beside it; never colour alone. */
export function ShareBar({ label, fraction, valueText, of }: ShareBarProps) {
  const { colors } = useTheme();
  const pct = Math.max(0, Math.min(100, fraction * 100));
  return (
    <View style={{ gap: 4 }} accessible accessibilityLabel={`${label}: ${valueText} ${of}`}>
      <View className="flex-row justify-between" style={{ gap: 8 }}>
        <Text variant="caption" color="muted" className="flex-1">
          {label}
        </Text>
        <Text variant="caption" tabular className="shrink-0 font-semibold">
          {valueText}
        </Text>
      </View>
      <View className="overflow-hidden rounded-full" style={{ height: 8, backgroundColor: colors.skeleton }}>
        <View style={{ width: `${pct}%`, height: 8, backgroundColor: colors.action }} />
      </View>
    </View>
  );
}
