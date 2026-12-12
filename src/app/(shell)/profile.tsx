// The STOCKIST's Account tab (B8b): Payout & verification, with the PIN and
// sign-out under it. The tab is "profile" because /account is the managers'
// Account screen.
import { useRouter } from "expo-router";
import { PayoutScreen } from "@/features/account";
import { useActiveRole } from "@/features/auth";
import { ShellTabScreen } from "@/features/shell";

export default function ProfileTab() {
  const role = useActiveRole();
  const router = useRouter();
  if (role === "STOCKIST") return <PayoutScreen onChangePin={() => router.push("/pin-change")} withSignOut testID="tab-profile" />;
  return <ShellTabScreen tab="profile" />;
}
