// A segmented control (the bucket and the preview's theme). The selected
// segment is the action fill with its on-action text; the rest are muted.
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
    <View accessibilityRole="tablist" accessibilityLabel={label} className="flex-row rounded-full border border-hairline bg-surface p-1" style={{ gap: 4 }}>
      {options.map((o) => {
        const on = o.key === value;
        return (
          <Pressable
            key={o.key}
            testID={`${testIDPrefix}-${o.key}`}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            onPress={() => onChange(o.key)}
            className={`flex-1 items-center justify-center rounded-full px-3 ${on ? "bg-action" : ""}`}
            style={{ minHeight: metrics.minTouch - 8 }}
          >
            <Text variant="label" color={on ? "on-action" : "muted"}>
              {o.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}
