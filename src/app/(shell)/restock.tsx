// The shop owner's Restock tab. B4d (2026-12-04): the orders on their way
// (live), buy again and recent invoices (60 s cache), and Monvelo's delivery
// code tile, composed here because the restock feature imports no other
// domain feature (Spec B §3, A6 §15). The shell gives this tab to
// RETAIL_SHOP_OWNER, and to a POS agent who owns a registered shop.
import { MonveloOwnerCodesTile } from "@/features/monvelo";
import { RestockHomeScreen } from "@/features/restock";

export default function RestockTab() {
  return <RestockHomeScreen testID="tab-restock" codes={<MonveloOwnerCodesTile span="2x1" />} />;
}
