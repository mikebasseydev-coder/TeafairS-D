// The LM's Dispatch tab. B5b (2026-12-04): paid web orders to dispatch,
// sent through the offline queue (Spec B §8).
import { useActiveRole } from "@/features/auth";
import { DeliveriesScreen } from "@/features/fulfilment";
import { ShellTabScreen } from "@/features/shell";

export default function DispatchTab() {
  const role = useActiveRole();
  if (role === "LOGISTICS_MANAGER") return <DeliveriesScreen section="dispatch" />;
  return <ShellTabScreen tab="dispatch" />;
}
