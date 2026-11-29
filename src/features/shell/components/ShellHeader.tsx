// The shell header (Spec B §10): the emblem (small, its one place outside the
// brand moments), the tenant chip, the queue's state and the account button.
// Presentational: the data and the actions come in as props.
import { Pressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Badge, Emblem, Text } from "@/shared/ui";

export type ShellHeaderProps = {
  title: string;
  subtitle: string;
  /** Present only when the person has another membership to switch to. */
  onSwitch?: () => void;
  onAccount: () => void;
  pending: number;
  attention: number;
};

export function ShellHeader({ title, subtitle, onSwitch, onAccount, pending, attention }: ShellHeaderProps) {
  const insets = useSafeAreaInsets();
  const chip = (
    <View className="flex-1" style={{ gap: 2 }}>
      <Text variant="heading" numberOfLines={1} testID="shell-tenant">
        {title}
      </Text>
      <View className="flex-row items-center" style={{ gap: 8 }}>
        <Text variant="label" color="muted" numberOfLines={1} testID="shell-role">
          {subtitle}
        </Text>
        {onSwitch ? (
          <Text variant="label" className="underline">
            Switch
          </Text>
        ) : null}
      </View>
    </View>
  );
  return (
    <View
      testID="shell-header"
      className="border-b border-hairline bg-surface"
      style={{ paddingTop: insets.top + 8, paddingLeft: insets.left + 12, paddingRight: insets.right + 12, paddingBottom: 8, gap: 8 }}
    >
      <View className="flex-row items-center" style={{ gap: 8 }}>
        <Emblem size={32} />
        {onSwitch ? (
          <Pressable
            testID="shell-switch"
            accessibilityRole="button"
            accessibilityLabel={`${title}, ${subtitle}. Switch tenant`}
            onPress={onSwitch}
            className="flex-1 flex-row items-center"
            style={{ minHeight: 48 }}
          >
            {chip}
          </Pressable>
        ) : (
          <View className="flex-1 flex-row items-center" style={{ minHeight: 48 }}>
            {chip}
          </View>
        )}
        <Pressable
          testID="shell-account"
          accessibilityRole="button"
          accessibilityLabel="Account"
          onPress={onAccount}
          className="items-center justify-center rounded-lg border border-control px-3"
          style={{ minHeight: 48 }}
        >
          <Text variant="label">Account</Text>
        </Pressable>
      </View>
      {pending > 0 || attention > 0 ? (
        <View className="flex-row flex-wrap" style={{ gap: 8 }} testID="shell-queue">
          {pending > 0 ? <Badge tone="pending" label={`${pending} waiting to send`} testID="shell-pending" /> : null}
          {attention > 0 ? <Badge tone="danger" label={`${attention} need${attention === 1 ? "s" : ""} attention`} testID="shell-attention" /> : null}
        </View>
      ) : null}
    </View>
  );
}
