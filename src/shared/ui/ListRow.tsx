import { Pressable, View } from "react-native";
import { Badge, type BadgeProps } from "./Badge";
import { LIST_ROW_HEIGHT } from "./sizes";
import { Text } from "./Text";

export type ListRowProps = {
  title: string;
  subtitle?: string;
  /** Right-aligned figure, e.g. an amount: tabular numerals. */
  meta?: string;
  badge?: Pick<BadgeProps, "tone" | "label">;
  onPress?: () => void;
  testID?: string;
  /**
   * Wrap the title and subtitle instead of cutting them to one line; the row
   * keeps LIST_ROW_HEIGHT as its minimum and grows (Monvelo lists on a
   * 360 dp phone, 2026-12-03).
   */
  wrap?: boolean;
};

export function ListRow({ title, subtitle, meta, badge, onPress, testID, wrap = false }: ListRowProps) {
  const lines = wrap ? undefined : 1;
  return (
    <Pressable
      testID={testID}
      disabled={!onPress}
      onPress={onPress}
      accessibilityRole={onPress ? "button" : undefined}
      className="flex-row items-center border-b border-hairline bg-surface px-4"
      style={wrap ? { minHeight: LIST_ROW_HEIGHT, paddingVertical: 12, gap: 12 } : { height: LIST_ROW_HEIGHT, gap: 12 }}
    >
      <View className="flex-1" style={{ gap: 2 }}>
        <Text variant="body" className="font-semibold" numberOfLines={lines}>
          {title}
        </Text>
        {subtitle ? (
          <Text variant="caption" color="muted" numberOfLines={lines}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      <View className="shrink-0 items-end" style={{ gap: 4 }}>
        {meta ? (
          <Text variant="body" tabular>
            {meta}
          </Text>
        ) : null}
        {badge ? <Badge tone={badge.tone} label={badge.label} /> : null}
      </View>
    </Pressable>
  );
}
