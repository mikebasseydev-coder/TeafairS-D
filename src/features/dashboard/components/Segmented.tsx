// A row of separate choice buttons (the period and the preview's theme). Each
// option is its own rounded button: the selected one is the action fill with
// its on-action text, the rest are the surface with a control border. Equal
// widths, one line each, and at least the theme's minimum touch height.
import { Pressable, View } from "react-native";
import { Text, useTheme } from "@/shared/ui";

export function Segmented<K extends string>({
  options,
  value,
  onChange,
  label,
  testIDPrefix,
}: {
  options: readonly { key: K; label: string }[];
  value: K;
  onChange: (k: K) => void;
  label: string;
  testIDPrefix: string;
}) {
  const { metrics } = useTheme();
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} className="flex-row" style={{ gap: 8 }}>
      {options.map((o) => {
        const on = o.key === value;
        return (
          <Pressable
            key={o.key}
            testID={`${testIDPrefix}-${o.key}`}
            accessibilityRole="radio"
            accessibilityLabel={o.label}
            accessibilityState={{ selected: on, checked: on }}
            onPress={() => onChange(o.key)}
            className={`flex-1 items-center justify-center rounded-full border px-2 ${on ? "border-action bg-action" : "border-control bg-surface"}`}
            style={{ minHeight: metrics.minTouch }}
          >
            <Text variant="label" color={on ? "on-action" : "ink"} numberOfLines={1}>
              {o.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}
