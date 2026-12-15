// The manager's Account (B6): opened from the header's Account button for the
// ZSM, TM and ASA (no sixth tab). Reached only signed in, past the PIN gate;
// any other role goes back to its shell. Monvelo's count is composed here,
// because the account feature imports no other domain feature (A6 §15).
import { Redirect, useRouter } from "expo-router";
import { useState } from "react";
import { AccountScreen, hasAccountScreen } from "@/features/account";
import { useActiveRole } from "@/features/auth";
import { MonveloDecisionsStat } from "@/features/monvelo";
import { TenantSwitcherSheet } from "@/features/shell";
import { useAccess, useMemberships, usePinUnlocked } from "@/features/tenant";

export default function AccountRoute() {
  const router = useRouter();
  const { ready, route } = useAccess();
  const unlocked = usePinUnlocked();
  const role = useActiveRole();
  const canSwitch = useMemberships().length > 1;
  const [switching, setSwitching] = useState(false);
  if (ready && (route !== "pin" || !unlocked)) return <Redirect href="/" />;
  if (ready && !hasAccountScreen(role)) return <Redirect href="/" />;
  const home = role === "ASA" ? "/today" : "/home";
  return (
    <>
      <AccountScreen
      decisions={<MonveloDecisionsStat />}
      // named, never router.back(): on the web a back can land on another shell tab (B5b)
      onBack={() => router.navigate(home)}
      onOpenInbox={() => router.push("/inbox")}
      onOpenPortfolio={() => router.navigate(home)}
      onOpenQueue={() => router.push("/queue")}
      onChangePin={() => router.push("/pin-change")}
      onSwitch={canSwitch ? () => setSwitching(true) : undefined}
      onOpenGallery={__DEV__ ? () => router.push("/gallery") : undefined}
      onOpenPayout={() => router.push("/payout")}
      onOpenTraining={() => router.push("/training")}
      />
      <TenantSwitcherSheet visible={switching} onClose={() => setSwitching(false)} />
    </>
  );
}
