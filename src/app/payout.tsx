// Payout & verification (B8b Addition 2): opened from the Account screen
// (ZSM, TM, ASA) or the Account sheet (ZSA, DSA, DSM). Reached only signed
// in, past the PIN gate; a role that holds no payout profile goes back to its
// shell. The STOCKIST has it as its Account tab instead.
import { Redirect, useRouter } from "expo-router";
import { PayoutScreen, hasAccountScreen, hasPayout } from "@/features/account";
import { useActiveRole } from "@/features/auth";
import { useAccess, usePinUnlocked } from "@/features/tenant";

export default function PayoutRoute() {
  const router = useRouter();
  const { ready, route } = useAccess();
  const unlocked = usePinUnlocked();
  const role = useActiveRole();
  if (ready && (route !== "pin" || !unlocked)) return <Redirect href="/" />;
  if (ready && !hasPayout(role)) return <Redirect href="/" />;
  // named, never router.back(): on the web a back can land on another shell tab (B5b)
  const back = hasAccountScreen(role) ? "/account" : "/";
  return <PayoutScreen onBack={() => router.navigate(back)} testID="payout" />;
}
