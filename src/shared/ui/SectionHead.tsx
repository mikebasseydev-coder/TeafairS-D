// A list section's head (Deliveries, 2026-12-04 design): the heading, a
// count chip beside it, and an optional muted note on the right ("Ready for
// rider"). The note wraps under the heading on a narrow phone; nothing is cut.
import { View } from "react-native";
import { Text } from "./Text";

/** A small round count; read as "<n> orders"-style words by screen readers through `label`. */
export function CountChip({ count, label, testID }: { count: number; label?: string; testID?: string }) {
  return (
    <View
      testID={testID}
      accessibilityRole="text"
      accessibilityLabel={label ?? String(count)}
      className="items-center justify-center rounded-full border border-tone-success bg-tone-success-subtle"
      style={{ minWidth: 28, minHeight: 28, paddingHorizontal: 8 }}
    >
      <Text variant="label" className="text-tone-success" tabular>
        {count}
      </Text>
    </View>
  );
}

export type SectionHeadProps = { title: string; count?: number; note?: string; testID?: string };

export function SectionHead({ title, count, note, testID }: SectionHeadProps) {
  return (
    <View className="flex-row flex-wrap items-center justify-between" style={{ gap: 8, rowGap: 2 }} testID={testID}>
      <View className="flex-row items-center" style={{ gap: 8, flexShrink: 1 }}>
        <Text variant="heading" testID={testID ? `${testID}-title` : undefined}>
          {title}
        </Text>
        {count !== undefined ? <CountChip count={count} testID={testID ? `${testID}-count` : undefined} /> : null}
      </View>
      {note ? (
        <Text variant="caption" color="muted">
          {note}
        </Text>
      ) : null}
    </View>
  );
}
