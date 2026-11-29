import { Redirect, useRouter } from "expo-router";
import { useCallback } from "react";
import { useShell } from "@/features/shell";
import { PinGateScreen, useAccess } from "@/features/tenant";

export default function PinRoute() {
  const router = useRouter();
  const { ready, route } = useAccess();
  const landing = useShell()?.landing;
  // the shell opens on this tenant's last tab, else its first (Spec B §5.2.3)
  const onUnlocked = useCallback(() => router.replace(landing ? `/${landing}` : "/"), [router, landing]);
  if (ready && route !== "pin") return <Redirect href="/" />;
  return <PinGateScreen onUnlocked={onUnlocked} />;
}
