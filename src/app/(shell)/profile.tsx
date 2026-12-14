// The Account tab. The STOCKIST's (B8b): Payout & verification, with the PIN
// and sign-out under it. The logistics manager's and the finance officer's
// (B8c): role, brand, PIN and sign-out; no payout. The tab is "profile" because /account is the managers'
// Account screen.
import { useRouter } from "expo-router";
import { PayoutScreen } from "@/features/account";
import { useActiveRole } from "@/features/auth";
import { ShellTabScreen, StaffAccountScreen } from "@/features/shell";

export default function ProfileTab() {
  const role = useActiveRole();
  const router = useRouter();
  // B9: the DSA and the premise retailer keep their payout details here too
  if (role === "STOCKIST" || role === "DSA" || role === "PREMISE_RETAILER") return <PayoutScreen onChangePin={() => router.push("/pin-change")} withSignOut testID="tab-profile" />;
  if (role === "LOGISTICS_MANAGER")
    return <StaffAccountScreen onChangePin={() => router.push("/pin-change")} note="Every central and regional warehouse of this brand" testID="tab-profile" />;
  if (role === "FINANCE_OFFICER")
    return <StaffAccountScreen onChangePin={() => router.push("/pin-change")} note="You clear bank transfers before the warehouse ships" testID="tab-profile" />;
  return <ShellTabScreen tab="profile" />;
}
