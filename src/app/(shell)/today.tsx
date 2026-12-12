// The field agent's Today tab. B4c (2026-12-04): ZSA and ASA get the live,
// uncached day (route, trade orders, shops covered, the device's queue) with
// Monvelo's holds tile, composed here because the field feature imports no
// other domain feature (Spec B §3, A6 §15). Any other role on this shell
// keeps the placeholder.
import { useRouter } from "expo-router";
import { useActiveRole } from "@/features/auth";
import { FIELD_TODAY_ROLES, FieldTodayScreen } from "@/features/field";
import { MonveloHoldsTile } from "@/features/monvelo";
import { ShellTabScreen } from "@/features/shell";
import { StockistTodayScreen } from "@/features/stockist";

export default function TodayTab() {
  const role = useActiveRole();
  const router = useRouter();
  if (role && (FIELD_TODAY_ROLES as readonly string[]).includes(role)) {
    return <FieldTodayScreen testID="tab-today" holds={<MonveloHoldsTile span="1x1" />} onOpenQueue={() => router.push("/queue")} />;
  }
  // B8b: the STOCKIST's depot day
  if (role === "STOCKIST") {
    return <StockistTodayScreen testID="tab-today" onOpenOrders={() => router.navigate("/orders")} onOpenStock={() => router.navigate("/stock")} />;
  }
  return <ShellTabScreen tab="today" />;
}
