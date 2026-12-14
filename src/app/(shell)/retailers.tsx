// The Retailers tab (B9): the DSA and the DSM register premise retailers and
// pair them with nearby shop owners.
import { useActiveRole } from "@/features/auth";
import { DSA_WORKSPACE_ROLES, RetailersScreen } from "@/features/dsa";
import { ShellTabScreen } from "@/features/shell";

export default function RetailersTab() {
  const role = useActiveRole();
  if (role && (DSA_WORKSPACE_ROLES as readonly string[]).includes(role)) return <RetailersScreen testID="tab-retailers" />;
  return <ShellTabScreen tab="retailers" />;
}
