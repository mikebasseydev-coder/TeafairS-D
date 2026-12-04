// The LM's Deliveries tab. B5b (2026-12-04): orders out for delivery,
// confirmed with the buyer's four-digit code (online only, Spec B §8).
import { useActiveRole } from "@/features/auth";
import { DeliveriesScreen } from "@/features/fulfilment";
import { ShellTabScreen } from "@/features/shell";

export default function DeliveriesTab() {
  const role = useActiveRole();
  if (role === "LOGISTICS_MANAGER") return <DeliveriesScreen section="deliver" />;
  return <ShellTabScreen tab="deliveries" />;
}
