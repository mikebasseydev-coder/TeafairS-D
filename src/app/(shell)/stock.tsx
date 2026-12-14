// The Stock tab (B8b, B8c): the STOCKIST's depot or the logistics manager's
// Central/Regional warehouses, stock per product, live. B8d: the logistics
// manager's tab gains two sections on a strip: the stockist depots
// (consignment stock and the releases) and the close of business.
import { useState } from "react";
import { View } from "react-native";
import { useActiveRole } from "@/features/auth";
import { CobScreen, StockistInventoryScreen } from "@/features/consignment";
import { ShellTabScreen } from "@/features/shell";
import { DeskStockScreen } from "@/features/warehouse";
import { ChoiceButtons } from "@/shared/ui";

type Section = "warehouse" | "stockists" | "cob";
const SECTIONS = [
  { key: "warehouse", label: "Warehouses" },
  { key: "stockists", label: "Stockists" },
  { key: "cob", label: "COB" },
] as const;

function LogisticsStock() {
  const [section, setSection] = useState<Section>("warehouse");
  return (
    <View className="flex-1 bg-canvas" testID="tab-stock">
      <View style={{ paddingHorizontal: 16, paddingTop: 12 }}>
        <ChoiceButtons options={SECTIONS} value={section} onChange={setSection} label="Section" testIDPrefix="stock-section" direction="strip" />
      </View>
      <View className="flex-1">
        {section === "warehouse" ? <DeskStockScreen desk="warehouse" /> : section === "stockists" ? <StockistInventoryScreen /> : <CobScreen />}
      </View>
    </View>
  );
}

export default function StockTab() {
  const role = useActiveRole();
  if (role === "STOCKIST") return <DeskStockScreen desk="depot" testID="tab-stock" />;
  if (role === "LOGISTICS_MANAGER") return <LogisticsStock />;
  return <ShellTabScreen tab="stock" />;
}
