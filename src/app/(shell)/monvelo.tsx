// The Monvelo tab. B4b (2026-12-03): live, uncached dashboards for ZSA, ASA,
// TM, CSM and TENANT_ADMIN; the shop owner's Monvelo stays a placeholder
// (B4d and Spec D).
import { useActiveRole } from "@/features/auth";
import { MONVELO_DASHBOARD_ROLES, MonveloTabScreen } from "@/features/monvelo";
import { ShellTabScreen } from "@/features/shell";

export default function MonveloTab() {
  const role = useActiveRole();
  if (role && (MONVELO_DASHBOARD_ROLES as readonly string[]).includes(role)) return <MonveloTabScreen />;
  return <ShellTabScreen tab="monvelo" />;
}
