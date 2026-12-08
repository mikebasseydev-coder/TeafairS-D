// Separate choice buttons (user rulings 2026-12-02 and 2026-12-03): each
// option is its own rounded button, 8 dp apart. The selected one is the action
// fill with its on-action text; the rest are the surface with a control
// border. A row gives equal widths and one line each (the dashboard period, a
// preview theme); a column gives full-width buttons with an optional second
// line (the tenant switcher: the tenant's name, then the role). Never a joined
// pill track and never a dropdown. Every button is at least the theme's
// minimum touch height. `selected="strong"` gives a row or column the dark
// action-strong fill of the strip pills, where a screen sets the two side by
// side (the B7 checkout beside the Pack / Carton pills, user 2026-12-07).
//
// A strip (Redmi 14C, user 2026-12-04) is for a row too long for a 360 dp
// phone, such as a preview's states: one line of pills that scrolls sideways,
// never wrapping a word. Each pill shows 36 dp tall and keeps its full width;
// its touch target is still the 48 dp minimum around it.
import { Pressable, ScrollView, View } from "react-native";
import type { SemanticTone } from "@/shared/tokens";
import { Text } from "./Text";
import { useTheme } from "./theme";

export type ChoiceOption<K extends string> = {
  key: K;
  label: string;
  sublabel?: string;
  disabled?: boolean;
  /** A strip only: a status dot before the label (the label still says it). */
  dot?: SemanticTone;
};

// Each tone's dot class is written out so NativeWind sees it.
const DOT: Record<SemanticTone, string> = {
  neutral: "bg-tone-neutral",
  brand: "bg-tone-brand",
  success: "bg-tone-success",
  warning: "bg-tone-warning",
  danger: "bg-tone-danger",
  info: "bg-tone-info",
  pending: "bg-tone-pending",
};

export type ChoiceButtonsProps<K extends string> = {
  options: readonly ChoiceOption<K>[];
  value: K | null;
  onChange: (k: K) => void;
  /** Read by screen readers as the group's name. */
  label: string;
  testIDPrefix: string;
  direction?: "row" | "column" | "strip";
  /** A strip only: the parent's side padding, so the strip runs edge to edge and its first pill starts 16 dp in. */
  bleed?: number;
  /** A row or column: the selected fill. `action` (default) or the strip pills' `strong`. */
  selected?: "action" | "strong";
};

export const CHOICE_GAP = 8;
/** Never under 48 dp, whatever the theme (B4b, user 2026-12-03); daylight's own minimum may be larger. */
export const MIN_CHOICE_HEIGHT = 48;
/** A strip pill's visible height and side padding; its touch target stays MIN_CHOICE_HEIGHT. */
export const STRIP_PILL_HEIGHT = 36;
export const STRIP_PILL_PADDING = 14;
export const STRIP_INSET = 16;

export function ChoiceButtons<K extends string>({ options, value, onChange, label, testIDPrefix, direction = "row", bleed = 0, selected = "action" }: ChoiceButtonsProps<K>) {
  const { metrics } = useTheme();
  if (direction === "strip") {
    return (
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        accessibilityRole="radiogroup"
        accessibilityLabel={label}
        style={{ marginHorizontal: -bleed, flexGrow: 0 }}
        contentContainerStyle={{ paddingHorizontal: STRIP_INSET, gap: CHOICE_GAP, alignItems: "center" }}
        testID={`${testIDPrefix}-strip`}
      >
        {options.map((o) => {
          const on = o.key === value;
          return (
            <Pressable
              key={o.key}
              testID={`${testIDPrefix}-${o.key}`}
              accessibilityRole="radio"
              accessibilityLabel={o.label}
              accessibilityState={{ selected: on, checked: on, disabled: !!o.disabled }}
              aria-checked={on}
              aria-disabled={!!o.disabled}
              disabled={o.disabled}
              onPress={() => onChange(o.key)}
              className="justify-center"
              style={{ flexShrink: 0, minHeight: Math.max(MIN_CHOICE_HEIGHT, metrics.minTouch) }}
            >
              <View
                className={`flex-row items-center justify-center rounded-full border ${on ? "border-action-strong bg-action-strong" : "border-control bg-surface"} ${
                  o.disabled && !on ? "opacity-60" : ""
                }`}
                style={{ minHeight: STRIP_PILL_HEIGHT, paddingHorizontal: STRIP_PILL_PADDING, gap: 6 }}
              >
                {o.dot ? <View className={`rounded-full ${DOT[o.dot]}`} style={{ width: 8, height: 8 }} importantForAccessibility="no" /> : null}
                <Text variant="label" color={on ? "on-action-strong" : "ink"} numberOfLines={1}>
                  {o.label}
                </Text>
              </View>
            </Pressable>
          );
        })}
      </ScrollView>
    );
  }
  const row = direction === "row";
  const strong = selected === "strong";
  const onBox = strong ? "border-action-strong bg-action-strong" : "border-action bg-action";
  const onText = strong ? "on-action-strong" : "on-action";
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} className={row ? "flex-row" : ""} style={{ gap: CHOICE_GAP }}>
      {options.map((o) => {
        const on = o.key === value;
        return (
          <Pressable
            key={o.key}
            testID={`${testIDPrefix}-${o.key}`}
            accessibilityRole="radio"
            accessibilityLabel={o.sublabel ? `${o.label}, ${o.sublabel}` : o.label}
            accessibilityState={{ selected: on, checked: on, disabled: !!o.disabled }}
            // react-native-web drops accessibilityState.checked on a radio; say it in ARIA too
            aria-checked={on}
            aria-disabled={!!o.disabled}
            disabled={o.disabled}
            onPress={() => onChange(o.key)}
            className={`justify-center border ${row ? "flex-1 items-center rounded-full px-2" : "rounded-lg px-4 py-2"} ${
              on ? onBox : "border-control bg-surface"
            } ${o.disabled && !on ? "opacity-60" : ""}`}
            style={{ minHeight: Math.max(MIN_CHOICE_HEIGHT, metrics.minTouch) }}
          >
            <Text variant="label" color={on ? onText : "ink"} className={row ? "text-center" : undefined}>
              {o.label}
            </Text>
            {o.sublabel ? (
              <Text variant="caption" color={on ? onText : "muted"} numberOfLines={row ? 1 : 3}>
                {o.sublabel}
              </Text>
            ) : null}
          </Pressable>
        );
      })}
    </View>
  );
}
