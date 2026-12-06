// Grouped action rows (B6, the Account screen): a small muted group heading
// and one bordered surface holding its rows, separated by hairlines. A row is
// an icon disc, a title, an optional muted line, an optional badge or count
// on the right, and a chevron when it opens something. Every row is at least
// 56 dp tall, so the whole row is the touch target.
import type { ReactNode } from "react";
import { Children, Fragment } from "react";
import { Pressable, View } from "react-native";
import { Badge, type BadgeProps } from "./Badge";
import { Glyph, IconDisc, type GlyphName, type IconDiscTone } from "./Glyph";
import { Text } from "./Text";
import { useTheme } from "./theme";

export const ACTION_ROW_MIN_HEIGHT = 56;

export function ActionGroup({ title, children, testID }: { title?: string; children: ReactNode; testID?: string }) {
  const rows = Children.toArray(children).filter(Boolean);
  return (
    <View style={{ gap: 8 }} testID={testID}>
      {title ? (
        <Text variant="label" color="muted" accessibilityRole="header" style={{ paddingHorizontal: 4 }}>
          {title}
        </Text>
      ) : null}
      <View className="overflow-hidden rounded-lg border border-hairline bg-surface">
        {rows.map((row, i) => (
          <Fragment key={i}>
            {i > 0 ? <View className="bg-hairline" style={{ height: 1, marginLeft: 64 }} /> : null}
            {row}
          </Fragment>
        ))}
      </View>
    </View>
  );
}

export type ActionRowProps = {
  icon: GlyphName;
  title: string;
  subtitle?: string;
  /** Status words on the right (the queue's state). */
  badge?: Pick<BadgeProps, "tone" | "label">;
  /** A count on the right (unread); zero shows nothing. */
  count?: number;
  countLabel?: string;
  tone?: IconDiscTone;
  onPress?: () => void;
  /** Content under the title, inside the row (the theme choice). */
  children?: ReactNode;
  disabled?: boolean;
  testID?: string;
};

export function ActionRow({ icon, title, subtitle, badge, count, countLabel, tone = "muted", onPress, children, disabled, testID }: ActionRowProps) {
  const { colors, tones } = useTheme();
  const opens = !!onPress && !children;
  const body = (
    <View className="flex-row items-center" style={{ gap: 12 }}>
      <IconDisc name={icon} tone={tone} size={40} />
      <View className="flex-1" style={{ gap: 2 }}>
        <Text variant="body" className={`font-semibold ${tone === "danger" ? "text-tone-danger" : ""}`}>
          {title}
        </Text>
        {subtitle ? (
          <Text variant="caption" color="muted" testID={testID ? `${testID}-subtitle` : undefined}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {badge ? <Badge tone={badge.tone} label={badge.label} testID={testID ? `${testID}-badge` : undefined} /> : null}
      {count ? (
        <View
          className="items-center justify-center rounded-full bg-action-strong"
          style={{ minWidth: 28, minHeight: 28, paddingHorizontal: 8 }}
          accessibilityRole="text"
          accessibilityLabel={countLabel ?? String(count)}
          testID={testID ? `${testID}-count` : undefined}
        >
          <Text variant="label" color="on-action-strong" tabular>
            {count > 99 ? "99+" : count}
          </Text>
        </View>
      ) : null}
      {opens ? <Glyph name="chevron" size={18} color={tone === "danger" ? tones.danger.mark : colors["ink-muted"]} /> : null}
    </View>
  );
  const frame = { minHeight: ACTION_ROW_MIN_HEIGHT, paddingVertical: 8, paddingHorizontal: 12, gap: 12 } as const;
  if (!onPress || children) {
    return (
      <View style={frame} testID={testID}>
        {body}
        {children ? <View style={{ paddingLeft: 52 }}>{children}</View> : null}
      </View>
    );
  }
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={[title, subtitle, badge?.label, count ? countLabel ?? String(count) : null].filter(Boolean).join(". ")}
      accessibilityState={{ disabled: !!disabled }}
      className={disabled ? "opacity-50" : undefined}
      style={({ pressed }) => [frame, pressed ? { opacity: 0.7 } : null]}
      testID={testID}
    >
      {body}
    </Pressable>
  );
}
