// One tab in the bottom bar. The route layout wraps it in expo-router's
// TabTrigger (asChild), which supplies `isFocused` and the press handler.
// Words, not icons: the state is in the weight and the indicator, never
// colour alone (Spec B §4.1).
import { Pressable, View, type PressableProps } from "react-native";
import { Text } from "@/shared/ui";

export type TabButtonProps = Omit<PressableProps, "children"> & { label: string; isFocused?: boolean };

export function TabButton({ label, isFocused, ...rest }: TabButtonProps) {
  return (
    <Pressable
      {...rest}
      accessibilityRole="tab"
      accessibilityLabel={label}
      accessibilityState={{ selected: !!isFocused }}
      className="flex-1 items-center justify-center"
      style={{ minHeight: 56 }}
    >
      <View className={`absolute top-0 h-1 w-10 rounded-b ${isFocused ? "bg-action-strong" : ""}`} />
      <Text variant="label" color={isFocused ? "ink" : "muted"} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}
