// The COB tab (B8d): Finance reads each stockist depot's close-of-business
// reconciliation and the logistics manager's sign-off notes.
import { useActiveRole } from "@/features/auth";
import { COB_ROLES, CobScreen } from "@/features/consignment";
import { ShellTabScreen } from "@/features/shell";

export default function CobTab() {
  const role = useActiveRole();
  if (role && (COB_ROLES as readonly string[]).includes(role)) return <CobScreen testID="tab-cob" />;
  return <ShellTabScreen tab="cob" />;
}
