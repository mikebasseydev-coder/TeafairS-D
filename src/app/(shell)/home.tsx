// The field-manager home. B4a's roles (ZSM, TM, ASM, DSA) get the live
// dashboard; any other role on this shell (DSM) keeps the placeholder, because
// the dashboard RPC refuses it.
import { useActiveRole } from "@/features/auth";
import { DashboardHomeScreen, OPERATIONAL_DASHBOARD_ROLES } from "@/features/dashboard";
import { ShellTabScreen } from "@/features/shell";

export default function HomeTab() {
  const role = useActiveRole();
  if (role && (OPERATIONAL_DASHBOARD_ROLES as readonly string[]).includes(role)) return <DashboardHomeScreen testID="tab-home" />;
  return <ShellTabScreen tab="home" />;
}
