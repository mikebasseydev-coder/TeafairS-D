// Reads the active tenant's dashboard for a period: on first show, again when
// the period changes, on demand, and when the device comes back online. A
// reply younger than the cache's 60 s is not fetched again on a period
// switch; Refresh always asks.
//
// Offline (Redmi check, 2026-12-03): the device's own state decides, because
// over `adb reverse` the local stack answers with every radio off. Going
// offline drops every figure (nothing stale shows), and no request is sent
// until the device is back; a reply still in flight then is discarded.
import { useCallback, useEffect, useRef, useState } from "react";
import { useClaims } from "@/features/auth";
import { useDeviceOffline } from "@/shared/network/connectivity";
import { networkError } from "@/shared/network/errors";
import type { Bucket } from "../services/dashboard-reply";
import { fetchDashboard } from "../services/dashboard-service";
import { selectEntry, useDashboardStore } from "../store/dashboard-store";

export const DASHBOARD_FRESH_MS = 60_000;

export function useDashboard(bucket: Bucket) {
  const { activeTenantId } = useClaims();
  const entry = useDashboardStore(selectEntry(activeTenantId, bucket));
  const deviceOffline = useDeviceOffline();
  // read by `load` after an await, to discard a reply that lands once offline
  const offlineRef = useRef(deviceOffline);
  useEffect(() => {
    offlineRef.current = deviceOffline;
  }, [deviceOffline]);

  const load = useCallback(async () => {
    const tenantId = activeTenantId;
    if (!tenantId) return;
    const store = useDashboardStore.getState();
    if (offlineRef.current) {
      store.fail(tenantId, bucket, networkError("The device is offline"));
      return;
    }
    store.start(tenantId, bucket);
    const r = await fetchDashboard(bucket);
    if (offlineRef.current) store.fail(tenantId, bucket, networkError("The device went offline"));
    else if (r.ok) store.succeed(tenantId, bucket, r.data, Date.now());
    else store.fail(tenantId, bucket, r.error);
  }, [activeTenantId, bucket]);

  // offline: drop every figure now; back online: the cleared store refetches below
  useEffect(() => {
    if (deviceOffline) useDashboardStore.getState().clear();
  }, [deviceOffline]);

  useEffect(() => {
    if (deviceOffline) return;
    const e = selectEntry(activeTenantId, bucket)(useDashboardStore.getState());
    const fresh = e?.receivedAt != null && e.view != null && Date.now() - e.receivedAt < DASHBOARD_FRESH_MS;
    if (!e?.loading && !fresh) void load();
  }, [activeTenantId, bucket, load, deviceOffline]);

  return { entry, refresh: load, deviceOffline };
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
