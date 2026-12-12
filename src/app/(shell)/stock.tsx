// The STOCKIST's Stock tab (B8b): the depot's stock per product, live.
import { useActiveRole } from "@/features/auth";
import { ShellTabScreen } from "@/features/shell";
import { StockistStockScreen } from "@/features/stockist";

export default function StockTab() {
  const role = useActiveRole();
  if (role === "STOCKIST") return <StockistStockScreen testID="tab-stock" />;
  return <ShellTabScreen tab="stock" />;
}
