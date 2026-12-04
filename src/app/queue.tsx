// Needs attention (B5): the changes this phone still has to send, opened
// from the header's queue button or the Today tile. Reached only signed in,
// past the PIN gate.
import { Redirect, useRouter } from "expo-router";
import { QueueScreen } from "@/features/queue";
import { useAccess, usePinUnlocked } from "@/features/tenant";

export default function QueueRoute() {
  const router = useRouter();
  const { ready, route } = useAccess();
  const unlocked = usePinUnlocked();
  if (ready && (route !== "pin" || !unlocked)) return <Redirect href="/" />;
  return <QueueScreen onBack={() => (router.canGoBack() ? router.back() : router.replace("/"))} />;
}
