// The read-only shell (TENANT_ADMIN, CLIENT_SERVICE_MANAGER): the B4a figures,
// read-only, and TeafairWeb for their work. The link shows only when the build
// is given its address.
import { Linking } from "react-native";
import { useActiveRole } from "@/features/auth";
import { DashboardHomeScreen, READ_ONLY_DASHBOARD_ROLES } from "@/features/dashboard";
import { ShellTabScreen } from "@/features/shell";

const WEB_URL = process.env.EXPO_PUBLIC_TEAFAIRWEB_URL;

export default function SummaryTab() {
  const role = useActiveRole();
  const openWeb = WEB_URL ? () => void Linking.openURL(WEB_URL) : undefined;
  if (role && (READ_ONLY_DASHBOARD_ROLES as readonly string[]).includes(role)) return <DashboardHomeScreen readOnly onOpenWeb={openWeb} testID="tab-summary" />;
  return <ShellTabScreen tab="summary" onOpenWeb={openWeb} />;
}
