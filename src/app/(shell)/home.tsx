// The field-manager home. B4a's roles (ZSM, TM, ASM and, since B8a, DSM) get
// the live dashboard; any other role on this shell (the DSA, until B9) keeps
// the placeholder, because the dashboard RPC refuses it. B5b: the ZSM, TM and DSM open Deliveries from
// here (their bar already holds five tabs).
import { View } from "react-native";
import { useRouter } from "expo-router";
import { useActiveRole } from "@/features/auth";
import { DashboardHomeScreen, OPERATIONAL_DASHBOARD_ROLES } from "@/features/dashboard";
import { DsaHomeScreen } from "@/features/dsa";
import { FIELD_FULFILMENT_ROLES } from "@/features/fulfilment";
import { ShellTabScreen } from "@/features/shell";
import { Button } from "@/shared/ui";

export default function HomeTab() {
  const role = useActiveRole();
  const router = useRouter();
  // B9: the DSA's premise retailer overview
  if (role === "DSA") {
    return <DsaHomeScreen testID="tab-home" onRetailers={() => router.navigate("/retailers")} onOrders={() => router.navigate("/orders")} />;
  }
  const deliveries = !!role && (FIELD_FULFILMENT_ROLES as readonly string[]).includes(role);
  const home =
    role && (OPERATIONAL_DASHBOARD_ROLES as readonly string[]).includes(role) ? <DashboardHomeScreen testID="tab-home" /> : <ShellTabScreen tab="home" />;
  if (!deliveries) return home;
  return (
    <View className="flex-1 bg-canvas">
      <View style={{ paddingHorizontal: 16, paddingTop: 12 }}>
        <Button label="Deliveries" variant="secondary" onPress={() => router.push("/fulfilment")} testID="open-deliveries" />
      </View>
      <View className="flex-1">{home}</View>
    </View>
  );
}
