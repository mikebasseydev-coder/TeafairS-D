// Reads the active tenant's dashboard for a period: on first show, again when
// the period changes, and on demand. A reply younger than the cache's 60 s is
// not fetched again on a period switch; Refresh always asks.
import { useCallback, useEffect, useState } from "react";
import { useClaims } from "@/features/auth";
import type { Bucket } from "../services/dashboard-reply";
import { fetchDashboard } from "../services/dashboard-service";
import { selectEntry, useDashboardStore } from "../store/dashboard-store";

export const DASHBOARD_FRESH_MS = 60_000;

export function useDashboard(bucket: Bucket) {
  const { activeTenantId } = useClaims();
  const entry = useDashboardStore(selectEntry(activeTenantId, bucket));

  const load = useCallback(async () => {
    const tenantId = activeTenantId;
    if (!tenantId) return;
    const store = useDashboardStore.getState();
    store.start(tenantId, bucket);
    const r = await fetchDashboard(bucket);
    if (r.ok) store.succeed(tenantId, bucket, r.data, Date.now());
    else store.fail(tenantId, bucket, r.error);
  }, [activeTenantId, bucket]);

  useEffect(() => {
    const e = selectEntry(activeTenantId, bucket)(useDashboardStore.getState());
    const fresh = e?.receivedAt != null && Date.now() - e.receivedAt < DASHBOARD_FRESH_MS;
    if (!e?.loading && !fresh) void load();
  }, [activeTenantId, bucket, load]);

  return { entry, refresh: load };
}

/** A clock for "Updated Xs ago", ticking every 10 s while the screen is open. */
export function useNow(intervalMs = 10_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}
