// Line glyphs for the tiles, in an icon disc of the action-strong fill
// (canvas on dark) drawn with its on-action-strong colour. B6 adds the
// account and inbox glyphs and the disc's tones: "strong" (the fill; an
// unread inbox row), "muted" (a bordered surface; a read row, a plain list
// action) and "danger" (sign out).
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
  // B6: the account and the inbox
  shield: "M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6l7-3zM9 12l2 2 4-4",
  pin: "M12 21s-6-5.5-6-10a6 6 0 1 1 12 0c0 4.5-6 10-6 10zM12 13a2 2 0 1 0 0-4 2 2 0 0 0 0 4z",
  sync: "M4 12a8 8 0 0 1 13.7-5.6L20 9M20 4v5h-5M20 12a8 8 0 0 1-13.7 5.6L4 15M4 20v-5h5",
  sun: "M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4",
  exit: "M14 4h5v16h-5M10 8l-4 4 4 4M6 12h10",
  chat: "M4 5h16v11H9l-5 4V5z",
  key: "M8 15a4 4 0 1 1 3.5-6M11.5 9H21v3M17 9v3M8 13a2 2 0 1 0 0-4 2 2 0 0 0 0 4z",
  store: "M4 9l1.5-5h13L20 9M5 9v11h14V9M10 20v-5h4v5M4 9h16",
  chevron: "M9 6l6 6-6 6",
  back: "M15 6l-6 6 6 6",
  pen: "M4 20h4L19 9l-4-4L4 16v4zM14 6l4 4",
  grid: "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z",
  plus: "M12 5v14M5 12h14",
  minus: "M5 12h14",
  trash: "M4 7h16M10 7V4h4v3M6.5 7l1 13h9l1-13M10 11v5M14 11v5",
  cart: "M3 4h2.5l2.2 10.5h10.6L20.5 7H6.4M9.5 20a1.3 1.3 0 1 0 0-2.6 1.3 1.3 0 0 0 0 2.6zM17 20a1.3 1.3 0 1 0 0-2.6 1.3 1.3 0 0 0 0 2.6z",
} as const;

export type GlyphName = keyof typeof PATHS;
export type IconDiscTone = "strong" | "muted" | "danger";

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

const DISC: Record<IconDiscTone, string> = {
  strong: "bg-action-strong",
  muted: "border border-hairline bg-canvas",
  danger: "border border-tone-danger bg-tone-danger-subtle",
};

export function IconDisc({ name, size = 36, tone = "strong", testID }: { name: GlyphName; size?: number; tone?: IconDiscTone; testID?: string }) {
  const { colors, tones } = useTheme();
  const g = Math.round(size * 0.5);
  const stroke = tone === "strong" ? colors["on-action-strong"] : tone === "danger" ? tones.danger.mark : colors["ink-muted"];
  return (
    <View
      className={`items-center justify-center rounded-full ${DISC[tone]}`}
      style={{ width: size, height: size }}
      importantForAccessibility="no"
      accessibilityElementsHidden
      testID={testID}
    >
      <Svg width={g} height={g} viewBox="0 0 24 24" fill="none">
        <Path d={PATHS[name]} stroke={stroke} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" />
      </Svg>
    </View>
  );
}
