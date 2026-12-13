// The Stock tab (B8b, B8c): the STOCKIST's depot or the logistics manager's
// Central/Regional warehouses, stock per product, live.
import { useActiveRole } from "@/features/auth";
import { ShellTabScreen } from "@/features/shell";
import { DeskStockScreen } from "@/features/warehouse";

export default function StockTab() {
  const role = useActiveRole();
  if (role === "STOCKIST") return <DeskStockScreen desk="depot" testID="tab-stock" />;
  if (role === "LOGISTICS_MANAGER") return <DeskStockScreen desk="warehouse" testID="tab-stock" />;
  return <ShellTabScreen tab="stock" />;
}
