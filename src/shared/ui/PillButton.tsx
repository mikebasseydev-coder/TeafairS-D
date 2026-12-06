// A pressable pill in the Badge's exact frame (BADGE_FRAME: shape, height,
// padding, border, caption semibold), inside a 48 dp touch target, so a
// control reads as the same family as the role pill beside it (Redmi report
// 2026-12-06). Unselected: the surface with the control border. Selected: the
// strong action fill with a check, so the state never rests on colour alone.
import { Pressable, View } from "react-native";
import { Glyph, type GlyphName } from "./Glyph";
import { BADGE_FRAME } from "./native-frame";
import { Text } from "./Text";
import { useTheme } from "./theme";

export type PillButtonProps = {
  label: string;
  onPress: () => void;
  /** A radio pill's state; leave it out for a plain button pill. */
  selected?: boolean;
  /** A trailing glyph (the tenant pill's switch arrows). */
  icon?: GlyphName;
  accessibilityLabel?: string;
  testID?: string;
};

export function PillButton({ label, onPress, selected, icon, accessibilityLabel, testID }: PillButtonProps) {
  const { colors, metrics } = useTheme();
  const touch = Math.max(48, metrics.minTouch);
  const radio = selected !== undefined;
  const on = selected === true;
  const ink = on ? colors["on-action-strong"] : colors.ink;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole={radio ? "radio" : "button"}
      accessibilityState={radio ? { selected: on, checked: on } : undefined}
      // react-native-web drops accessibilityState.checked on a radio; say it in ARIA too
      aria-checked={radio ? on : undefined}
      accessibilityLabel={accessibilityLabel ?? label}
      className="justify-center"
      style={{ minHeight: touch, minWidth: touch, flexShrink: 0 }}
      testID={testID}
    >
      <View
        className={`flex-row items-center justify-center rounded-full ${on ? "border-action-strong bg-action-strong" : "border-control bg-surface"}`}
        style={{
          borderWidth: metrics.badgeBorder,
          gap: 4,
          minHeight: BADGE_FRAME.minHeight,
          minWidth: BADGE_FRAME.minWidth,
          paddingHorizontal: BADGE_FRAME.paddingHorizontal,
          paddingVertical: BADGE_FRAME.paddingVertical,
        }}
        testID={testID ? `${testID}-pill` : undefined}
      >
        {on ? <Glyph name="check" size={14} color={ink} /> : null}
        <Text
          variant="caption"
          numberOfLines={1}
          className="font-semibold"
          style={{ color: ink, lineHeight: BADGE_FRAME.lineHeight, includeFontPadding: false, textAlignVertical: "center" }}
        >
          {label}
        </Text>
        {icon ? <Glyph name={icon} size={14} color={ink} /> : null}
      </View>
    </Pressable>
  );
}
