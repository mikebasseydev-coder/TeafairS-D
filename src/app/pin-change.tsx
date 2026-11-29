import { Redirect, useRouter } from "expo-router";
import { PinChangeScreen, useAccess, usePinUnlocked } from "@/features/tenant";

export default function PinChangeRoute() {
  const router = useRouter();
  const { ready, route } = useAccess();
  const unlocked = usePinUnlocked();
  if (ready && (route !== "pin" || !unlocked)) return <Redirect href="/" />;
  // pushed over the shell: done returns to the tab it came from
  return <PinChangeScreen onDone={() => (router.canGoBack() ? router.back() : router.replace("/"))} />;
}
