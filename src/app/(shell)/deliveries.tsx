// The LM's Deliveries tab. B5b (2026-12-04): orders out for delivery,
// confirmed with the buyer's four-digit code (online only, Spec B §8).
// B8c (2026-12-13): the LM's web dispatch moved here too ("all"), so the
// warehouse's trade orders could take Today, Orders and Stock.
import { useActiveRole } from "@/features/auth";
import { DeliveriesScreen } from "@/features/fulfilment";
import { ShellTabScreen } from "@/features/shell";

export default function DeliveriesTab() {
  const role = useActiveRole();
  if (role === "LOGISTICS_MANAGER") return <DeliveriesScreen />;
  return <ShellTabScreen tab="deliveries" />;
}
