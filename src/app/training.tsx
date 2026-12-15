// Account → Training guide & sandbox (2026-12-15): every role, reached from
// the full Account screen (ZSM, TM, ASA) or the header's Account sheet.
// Signed in and past the PIN gate only.
import { Redirect, useRouter } from "expo-router";
import { hasAccountScreen } from "@/features/account";
import { useActiveRole } from "@/features/auth";
import { useAccess, usePinUnlocked } from "@/features/tenant";
import { TrainingScreen } from "@/features/training";

export default function TrainingRoute() {
  const router = useRouter();
  const { ready, route } = useAccess();
  const unlocked = usePinUnlocked();
  const role = useActiveRole();
  if (ready && (route !== "pin" || !unlocked)) return <Redirect href="/" />;
  // named, never router.back(): on the web a back can land on another shell tab (B5b)
  return <TrainingScreen onBack={() => router.navigate(hasAccountScreen(role) ? "/account" : "/")} onStartSandbox={() => router.push("/training-sandbox")} />;
}
