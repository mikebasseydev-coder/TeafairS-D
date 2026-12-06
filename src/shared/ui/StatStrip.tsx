// A row of figures (B6, the Account screen's footprint): equal cells, each a
// figure and its words, with an optional muted note. Three across even at
// 360 dp; the words wrap, the figure never does. A cell is a slot, so a
// feature may place a cell it does not own (Monvelo's count, composed in
// src/app).
import type { ReactNode } from "react";
import { View } from "react-native";
import { Skeleton } from "./Skeleton";
import { Text } from "./Text";

export type StatCellProps = {
  label: string;
  value: string | null;
  note?: string;
  /** Loading: a placeholder where the figure goes. */
  loading?: boolean;
  /** Offline or refused: the figure gives way to these words. */
  unavailable?: string;
  testID?: string;
};

export function StatCell({ label, value, note, loading, unavailable, testID }: StatCellProps) {
  return (
    <View
      className="flex-1 rounded-lg border border-hairline bg-surface"
      accessible
      style={{ padding: 12, gap: 4, minHeight: 96 }}
      accessibilityLabel={[label, value ?? unavailable, note].filter(Boolean).join(", ")}
      testID={testID}
    >
      {value !== null ? (
        <Text variant="title" tabular numberOfLines={1} adjustsFontSizeToFit testID={testID ? `${testID}-value` : undefined}>
          {value}
        </Text>
      ) : loading ? (
        <Skeleton width="60%" height={28} />
      ) : (
        <Text variant="label" color="muted" testID={testID ? `${testID}-value` : undefined}>
          {unavailable ?? "—"}
        </Text>
      )}
      <Text variant="caption" className="font-semibold">
        {label}
      </Text>
      {note ? (
        <Text variant="caption" color="muted" testID={testID ? `${testID}-note` : undefined}>
          {note}
        </Text>
      ) : null}
    </View>
  );
}

export function StatStrip({ children, testID }: { children: ReactNode; testID?: string }) {
  return (
    <View className="flex-row" style={{ gap: 8 }} testID={testID}>
      {children}
    </View>
  );
}
