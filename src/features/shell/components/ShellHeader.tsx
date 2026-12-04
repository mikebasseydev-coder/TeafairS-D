// The shell header (Spec B §10): the emblem (small, its one place outside the
// brand moments), the tenant chip, the queue's state and the account button.
// Presentational: the data and the actions come in as props.
import { Pressable, View, useWindowDimensions } from "react-native";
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
  /** Opens Needs attention (B5): the route pushes /queue. */
  onOpenQueue?: () => void;
};

/**
 * A header action as its own bordered button: the surface with a control
 * border, rounded, 8 dp from its neighbour; the inactive style of
 * ChoiceButtons (user ruling 2026-12-03: never an underlined text link).
 */
function HeaderButton({ label, accessibilityLabel, onPress, testID }: { label: string; accessibilityLabel: string; onPress: () => void; testID: string }) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      className="items-center justify-center rounded-full border border-control bg-surface px-4"
      style={{ minHeight: 48 }}
    >
      <Text variant="label" numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

/**
 * Below this width the tenant name gets its own full-width line under the
 * emblem and the buttons: beside Switch and Account a 360 dp phone left it
 * about 100 dp, and "Sureach Nigeria Limited" was cut (Redmi 14C, 2026-12-03).
 */
export const HEADER_STACK_BELOW = 600;

export function ShellHeader({ title, subtitle, onSwitch, onAccount, pending, attention, onOpenQueue }: ShellHeaderProps) {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const stacked = width < HEADER_STACK_BELOW;
  // never clamped: the whole tenant name and role, on as many lines as they take
  const names = (
    <View className={stacked ? undefined : "flex-1 justify-center"} style={{ gap: 2, minHeight: stacked ? undefined : 48 }} testID="shell-names">
      <Text variant="heading" testID="shell-tenant">
        {title}
      </Text>
      <Text variant="label" color="muted" testID="shell-role">
        {subtitle}
      </Text>
    </View>
  );
  const buttons = (
    <>
      {onSwitch ? (
        <HeaderButton testID="shell-switch" label="Switch" accessibilityLabel={`Switch tenant. Now ${title}, ${subtitle}`} onPress={onSwitch} />
      ) : null}
      <HeaderButton testID="shell-account" label="Account" accessibilityLabel="Account" onPress={onAccount} />
    </>
  );
  return (
    <View
      testID="shell-header"
      className="border-b border-hairline bg-surface"
      style={{ paddingTop: insets.top + 8, paddingLeft: insets.left + 12, paddingRight: insets.right + 12, paddingBottom: 8, gap: 8 }}
    >
      <View className="flex-row items-center" style={{ gap: 8 }}>
        <Emblem size={32} />
        {stacked ? <View className="flex-1" /> : names}
        {buttons}
      </View>
      {stacked ? names : null}
      {pending > 0 || attention > 0 ? (
        <Pressable
          onPress={onOpenQueue}
          disabled={!onOpenQueue}
          accessibilityRole="button"
          accessibilityLabel={`Changes on this phone: ${pending} waiting to send, ${attention} needing attention`}
          className="flex-row flex-wrap items-center self-start rounded-lg border border-control bg-surface"
          style={{ gap: 8, minHeight: 48, paddingHorizontal: 8, paddingVertical: 6 }}
          testID="shell-queue"
        >
          {pending > 0 ? <Badge tone="pending" label={`${pending} waiting to send`} testID="shell-pending" /> : null}
          {attention > 0 ? <Badge tone="danger" label={`${attention} need${attention === 1 ? "s" : ""} attention`} testID="shell-attention" /> : null}
        </Pressable>
      ) : null}
    </View>
  );
}
