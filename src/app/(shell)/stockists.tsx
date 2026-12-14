// The Stockists tab (B8d): the TENANT_ADMIN reads every stockist depot's
// consignment stock and its close of business (the LM has them on Stock).
import { useActiveRole } from "@/features/auth";
import { ConsignmentScreen } from "@/features/consignment";
import { ShellTabScreen } from "@/features/shell";

export default function StockistsTab() {
  const role = useActiveRole();
  if (role === "TENANT_ADMIN") return <ConsignmentScreen testID="tab-stockists" />;
  return <ShellTabScreen tab="stockists" />;
}
