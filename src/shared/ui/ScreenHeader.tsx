// A screen's head (the 2026-12-04 Deliveries design, applied to B4a–B4d):
// one title at the display size, a status pill on the right that says what
// the figures are (live, offline, read only, preview), and an optional muted
// line under it. Never a second heading below it. The pill wraps under the
// title on a narrow phone; nothing is cut.
import type { ReactNode } from "react";
import { View } from "react-native";
import type { SemanticTone } from "@/shared/tokens";
import { Badge } from "./Badge";
import { Text } from "./Text";

export type HeaderPill = { tone: SemanticTone; label: string; testID?: string };

export type ScreenHeaderProps = {
  title: string;
  /** The pills on the right, in order (a status, then "Read only"). */
  pills?: HeaderPill[];
  /** A muted line under the title (the scope, the shops). */
  subtitle?: string;
  subtitleTestID?: string;
  titleTestID?: string;
  /** Anything that belongs to the head (a period strip, the read line). */
  children?: ReactNode;
  testID?: string;
};

export function ScreenHeader({ title, pills, subtitle, subtitleTestID, titleTestID, children, testID }: ScreenHeaderProps) {
  return (
    <View style={{ gap: 8 }} testID={testID}>
      <View className="flex-row flex-wrap items-start justify-between" style={{ gap: 8 }}>
        <Text variant="display" accessibilityRole="header" testID={titleTestID} style={{ flexShrink: 1 }}>
          {title}
        </Text>
        {pills?.length ? (
          <View className="flex-row flex-wrap" style={{ gap: 8, paddingTop: 4 }}>
            {pills.map((p) => (
              <Badge key={p.label} tone={p.tone} label={p.label} testID={p.testID} />
            ))}
          </View>
        ) : null}
      </View>
      {subtitle ? (
        <Text variant="caption" color="muted" testID={subtitleTestID}>
          {subtitle}
        </Text>
      ) : null}
      {children}
    </View>
  );
}
