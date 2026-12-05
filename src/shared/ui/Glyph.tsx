// Line glyphs for the tiles, in an icon disc of the action-strong fill
// (canvas on dark) drawn with its on-action-strong colour.
import { View } from "react-native";
import Svg, { Path } from "react-native-svg";
import { useTheme } from "./theme";

const PATHS = {
  truck: "M3 7h10v8H3zM13 10h4l3 3v2h-7M6.5 18.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zM16.5 18.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3z",
  box: "M12 3l8 4.5v9L12 21l-8-4.5v-9L12 3zM4 7.5l8 4.5 8-4.5M12 12v9",
  check: "M5 12.5l4.5 4.5L19 7.5",
  bell: "M6 16V11a6 6 0 1 1 12 0v5l1.5 2h-15L6 16zM10 20a2 2 0 0 0 4 0",
  people: "M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 6.5M18 14a6.5 6.5 0 0 1 3.5 6",
  ticket: "M4 7h16v3a2 2 0 0 0 0 4v3H4v-3a2 2 0 0 0 0-4V7zM14 7v10",
  arrow: "M5 12h14M13 6l6 6-6 6",
} as const;

export type GlyphName = keyof typeof PATHS;

/** A bare line glyph in a given colour (a button's icon); decorative, so hidden from screen readers. */
export function Glyph({ name, size = 18, color }: { name: GlyphName; size?: number; color: string }) {
  return (
    <View importantForAccessibility="no" accessibilityElementsHidden>
      <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
        <Path d={PATHS[name]} stroke={color} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" />
      </Svg>
    </View>
  );
}

export function IconDisc({ name, size = 36 }: { name: GlyphName; size?: number }) {
  const { colors } = useTheme();
  const g = Math.round(size * 0.5);
  return (
    <View className="items-center justify-center rounded-full bg-action-strong" style={{ width: size, height: size }} importantForAccessibility="no">
      <Svg width={g} height={g} viewBox="0 0 24 24" fill="none">
        <Path d={PATHS[name]} stroke={colors["on-action-strong"]} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" />
      </Svg>
    </View>
  );
}
