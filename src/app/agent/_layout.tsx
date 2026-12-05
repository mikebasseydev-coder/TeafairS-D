// The Monvelo agent shell (Spec B §9.3, §10): agent members with no tenant.
// No PIN gate (the PIN belongs to a tenant membership) and no tenant switch.
import { Redirect } from "expo-router";
import { TabList, TabSlot, TabTrigger, Tabs } from "expo-router/ui";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AGENT_TABS, AgentShellHeader, TAB_COPY, TabButton } from "@/features/shell";
import { useAccess } from "@/features/tenant";

export default function AgentLayout() {
  const { ready, route } = useAccess();
  const insets = useSafeAreaInsets();
  if (ready && route !== "agent") return <Redirect href="/" />;
  return (
    <View className="flex-1 bg-canvas" testID="shell-monvelo-agent">
      <AgentShellHeader />
      <Tabs style={{ flex: 1 }}>
        <TabSlot />
        <TabList
          className="flex-row border-t border-hairline bg-surface"
          style={{ paddingBottom: insets.bottom, paddingLeft: insets.left, paddingRight: insets.right }}
        >
          {AGENT_TABS.map((t) => (
            <TabTrigger key={t} name={t} href={`/agent/${t}`} asChild testID={`tabbar-${t}`}>
              <TabButton label={TAB_COPY[t].label} />
            </TabTrigger>
          ))}
        </TabList>
      </Tabs>
    </View>
  );
}
