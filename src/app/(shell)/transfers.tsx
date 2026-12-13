// The Transfers tab (B8c): Finance clears bank transfers before a
// Central/Regional warehouse ships. FINANCE_OFFICER and TENANT_ADMIN.
import { useActiveRole } from "@/features/auth";
import { FINANCE_ROLES, TransfersScreen } from "@/features/finance";
import { ShellTabScreen } from "@/features/shell";

export default function TransfersTab() {
  const role = useActiveRole();
  if (role && (FINANCE_ROLES as readonly string[]).includes(role)) return <TransfersScreen testID="tab-transfers" />;
  return <ShellTabScreen tab="transfers" />;
}
