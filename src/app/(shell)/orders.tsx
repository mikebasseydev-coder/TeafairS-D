// The Orders tab. B7 (2026-12-06): a field rep (ZSA, ASA) orders from the
// trade catalogue here and reviews the cart at /cart; every other role with
// this tab (the DSM) keeps the shell's placeholder until Spec C.
import { useRouter } from "expo-router";
import { useActiveRole } from "@/features/auth";
import { CatalogueScreen, ORDERING_ROLES } from "@/features/catalogue";
import { DsaOrdersScreen } from "@/features/dsa";
import { ResellerOrdersScreen } from "@/features/reseller";
import { ShellTabScreen } from "@/features/shell";
import { DeskOrdersScreen } from "@/features/warehouse";

export default function OrdersTab() {
  const router = useRouter();
  const role = useActiveRole();
  if (role && (ORDERING_ROLES as readonly string[]).includes(role)) {
    return <CatalogueScreen onReview={() => router.push("/cart")} testID="tab-orders" />;
  }
  // B8b: the STOCKIST confirms, dispatches and delivers its depot's trade orders
  if (role === "STOCKIST") return <DeskOrdersScreen desk="depot" testID="tab-orders" />;
  // B8c: the logistics manager's bank transfer orders, behind Finance's gate
  if (role === "LOGISTICS_MANAGER") return <DeskOrdersScreen desk="warehouse" testID="tab-orders" />;
  // B9: the premise retailer's own orders; the DSA's and DSM's retailers' orders
  if (role === "PREMISE_RETAILER") return <ResellerOrdersScreen testID="tab-orders" />;
  if (role === "DSA" || role === "DSM") return <DsaOrdersScreen testID="tab-orders" />;
  return <ShellTabScreen tab="orders" />;
}
