import { Redirect, useRouter } from "expo-router";
import { useCallback } from "react";
import { useShell } from "@/features/shell";
import { PinGateScreen, useAccess } from "@/features/tenant";

export default function PinRoute() {
  const router = useRouter();
  const { ready, route } = useAccess();
  const landing = useShell()?.landing;
  // The shell opens on this tenant's last tab, else its first (Spec B §5.2.3).
  // Until the tenant's nav store is bound there is no landing yet; the gate
  // calls this again when it changes, so an unlock never lands on a guess.
  const onUnlocked = useCallback(() => {
    if (landing) router.replace(`/${landing}`);
  }, [router, landing]);
  if (ready && route !== "pin") return <Redirect href="/" />;
  return <PinGateScreen onUnlocked={onUnlocked} />;
}
