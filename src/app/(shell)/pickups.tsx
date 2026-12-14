// The Pickups tab (B9): the shop owner's counter for paired premise
// retailers' pickups, and the shop's stock credit.
import { useActiveRole } from "@/features/auth";
import { PICKUP_ROLES, PickupsScreen } from "@/features/pickup";
import { ShellTabScreen } from "@/features/shell";

export default function PickupsTab() {
  const role = useActiveRole();
  if (role && (PICKUP_ROLES as readonly string[]).includes(role)) return <PickupsScreen testID="tab-pickups" />;
  return <ShellTabScreen tab="pickups" />;
}
