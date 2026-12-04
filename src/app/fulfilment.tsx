// Deliveries for the ZSM, TM and DSM (B5b): opened from Home, because their
// bottom bar already holds five tabs. Reached only signed in, past the PIN gate.
import { Redirect, useRouter } from "expo-router";
import { DeliveriesScreen } from "@/features/fulfilment";
import { useAccess, usePinUnlocked } from "@/features/tenant";

export default function FulfilmentRoute() {
  const router = useRouter();
  const { ready, route } = useAccess();
  const unlocked = usePinUnlocked();
  if (ready && (route !== "pin" || !unlocked)) return <Redirect href="/" />;
  // opened only from Home: back is Home, named, so the shell never lands on another tab
  return <DeliveriesScreen onBack={() => router.navigate("/home")} />;
}
