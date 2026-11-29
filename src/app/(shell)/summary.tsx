// The read-only shell (TENANT_ADMIN, CLIENT_SERVICE_MANAGER): their work is in
// TeafairWeb. The link shows only when the build is given its address.
import { Linking } from "react-native";
import { ShellTabScreen } from "@/features/shell";

const WEB_URL = process.env.EXPO_PUBLIC_TEAFAIRWEB_URL;

export default function SummaryTab() {
  return <ShellTabScreen tab="summary" onOpenWeb={WEB_URL ? () => void Linking.openURL(WEB_URL) : undefined} />;
}
