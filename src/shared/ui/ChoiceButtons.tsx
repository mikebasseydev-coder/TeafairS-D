// Separate choice buttons (user rulings 2026-12-02 and 2026-12-03): each
// option is its own rounded button, 8 dp apart. The selected one is the action
// fill with its on-action text; the rest are the surface with a control
// border. A row gives equal widths and one line each (the dashboard period, a
// preview theme); a column gives full-width buttons with an optional second
// line (the tenant switcher: the tenant's name, then the role). Never a joined
// pill track and never a dropdown. Every button is at least the theme's
// minimum touch height.
import { Pressable, View } from "react-native";
import { Text } from "./Text";
import { useTheme } from "./theme";

export type ChoiceOption<K extends string> = { key: K; label: string; sublabel?: string; disabled?: boolean };

export type ChoiceButtonsProps<K extends string> = {
  options: readonly ChoiceOption<K>[];
  value: K | null;
  onChange: (k: K) => void;
  /** Read by screen readers as the group's name. */
  label: string;
  testIDPrefix: string;
  direction?: "row" | "column";
};

export const CHOICE_GAP = 8;
/** Never under 48 dp, whatever the theme (B4b, user 2026-12-03); daylight's own minimum may be larger. */
export const MIN_CHOICE_HEIGHT = 48;

export function ChoiceButtons<K extends string>({ options, value, onChange, label, testIDPrefix, direction = "row" }: ChoiceButtonsProps<K>) {
  const { metrics } = useTheme();
  const row = direction === "row";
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
              on ? "border-action bg-action" : "border-control bg-surface"
            } ${o.disabled && !on ? "opacity-60" : ""}`}
            style={{ minHeight: Math.max(MIN_CHOICE_HEIGHT, metrics.minTouch) }}
          >
            <Text variant="label" color={on ? "on-action" : "ink"} className={row ? "text-center" : undefined}>
              {o.label}
            </Text>
            {o.sublabel ? (
              <Text variant="caption" color={on ? "on-action" : "muted"} numberOfLines={1}>
                {o.sublabel}
              </Text>
            ) : null}
          </Pressable>
        );
      })}
    </View>
  );
}
