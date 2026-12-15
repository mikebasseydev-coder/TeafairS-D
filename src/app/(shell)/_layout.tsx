// The tenant shells (Spec B §10): the header, the active role's tabs and the
// bottom bar. Reached only through the PIN gate. Each tab is its own route, so
// Spec C and D fill a tab without touching the shell; a tab outside the role's
// shell redirects to the shell's landing tab.
import { Redirect, useRouter, useSegments } from "expo-router";
import { TabList, TabSlot, TabTrigger, Tabs } from "expo-router/ui";
import { useEffect } from "react";
import { hasAccountScreen, hasPayout } from "@/features/account";
import { useActiveRole } from "@/features/auth";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { TAB_COPY, TabButton, TenantShellHeader, useRememberTab, useShell, type ShellTab } from "@/features/shell";
import { useAccess, usePinUnlocked } from "@/features/tenant";

export default function ShellLayout() {
  const router = useRouter();
  const { ready, route } = useAccess();
  const unlocked = usePinUnlocked();
  const shell = useShell();
  const segments = useSegments();
  const remember = useRememberTab();
  const insets = useSafeAreaInsets();
  const role = useActiveRole();
  const current = segments[segments.length - 1] as ShellTab | undefined;
  const allowed = !!shell && !!current && shell.tabs.includes(current);

  useEffect(() => {
    if (allowed && current) remember(current);
  }, [allowed, current, remember]);

  if (ready && (route !== "pin" || !unlocked)) return <Redirect href="/" />;
  if (!shell) return null;
  if (!allowed) return <Redirect href={`/${shell.landing}`} />;
  const bar = shell.tabs.length > 1;
  return (
    <View className="flex-1 bg-canvas" testID={`shell-${shell.kind}`}>
      <TenantShellHeader
        onChangePin={() => router.push("/pin-change")}
        onOpenQueue={() => router.push("/queue")}
        // B6: the ZSM, TM and ASA get the full Account screen, not a sixth tab
        onOpenAccount={hasAccountScreen(role) ? () => router.push("/account") : undefined}
        // B8b: the sheet's way to Payout & verification for the ZSA, DSA and DSM (the STOCKIST has its Account tab)
        onOpenPayout={hasPayout(role) && !hasAccountScreen(role) && role !== "STOCKIST" ? () => router.push("/payout") : undefined}
        // 2026-12-15: every role's Training guide & sandbox
        onOpenTraining={() => router.push("/training")}
      />
      <Tabs key={shell.kind} style={{ flex: 1 }}>
        <TabSlot />
        <TabList
          className="flex-row border-t border-hairline bg-surface"
          style={{ display: bar ? "flex" : "none", paddingBottom: insets.bottom, paddingLeft: insets.left, paddingRight: insets.right }}
        >
          {shell.tabs.map((t) => (
            <TabTrigger key={t} name={t} href={`/${t}`} asChild testID={`tabbar-${t}`}>
              <TabButton label={TAB_COPY[t].label} />
            </TabTrigger>
          ))}
        </TabList>
        {bar ? null : <View style={{ height: insets.bottom }} />}
      </Tabs>
    </View>
  );
}
