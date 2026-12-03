// B4a: the dashboard is read through the `dashboard-read` gateway only (D3):
// it checks the live membership, then serves a 60 s cached entry or runs the
// aggregate. The app never calls get_field_manager_dashboard directly.
import { gateway } from "@/shared/network/gateway";
import type { Result } from "@/shared/network/errors";
import { parseDashboard, type Bucket, type DashboardView } from "./dashboard-reply";

export async function fetchDashboard(bucket: Bucket): Promise<Result<DashboardView>> {
  const r = await gateway("dashboard-read", { bucket });
  if (!r.ok) return r;
  const view = parseDashboard(r.data);
  if (!view) {
    return {
      ok: false,
      error: { code: "BAD_REPLY", http: 200, message: "The dashboard reply could not be read.", details: null, terminal: true, class: "business" },
    };
  }
  return { ok: true, data: view };
}
