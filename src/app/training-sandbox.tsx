// The Sandbox Practice Mode (2026-12-15): practice only; nothing is sent,
// queued or saved. Signed in and past the PIN gate only.
import { Redirect, useRouter } from "expo-router";
import { useAccess, usePinUnlocked } from "@/features/tenant";
import { SandboxScreen } from "@/features/training";

export default function TrainingSandboxRoute() {
  const router = useRouter();
  const { ready, route } = useAccess();
  const unlocked = usePinUnlocked();
  if (ready && (route !== "pin" || !unlocked)) return <Redirect href="/" />;
  // back to the guide it was opened from, never a second copy of it (as the Inbox, B6)
  return <SandboxScreen onDone={() => router.dismissTo("/training")} />;
}
