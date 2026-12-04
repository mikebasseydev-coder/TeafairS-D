// The restock tab (B4d): the live, uncached active orders, the cached buy
// again and invoices, and Monvelo's delivery-code tile. The restock feature
// imports no other domain feature (Spec B §3, A6 §15), so the route composes
// the code tile and hands it in. Each read key carries the tenant, so a tenant
// switch starts afresh and never shows the previous tenant's figures.
import { useEffect, useState, type ReactElement } from "react";
import { useClaims } from "@/features/auth";
import { useLiveRead } from "@/shared/network/live-read";
import { readActiveOrders, readRestock } from "../services/restock-service";
import { RestockHomeView } from "./RestockHomeView";

/** The cache keeps an entry 60 s; reading it more often than that only reads the same entry. */
const RESTOCK_POLL_MS = 60_000;

function useNow(intervalMs = 10_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}

export function RestockHomeScreen({ codes, testID = "tab-restock" }: { codes: ReactElement; testID?: string }) {
  const { activeTenantId } = useClaims();
  const active = useLiveRead(activeTenantId ? `restock-active:${activeTenantId}` : null, readActiveOrders);
  const restock = useLiveRead(activeTenantId ? `restock-cached:${activeTenantId}` : null, readRestock, RESTOCK_POLL_MS);
  return <RestockHomeView active={active} restock={restock} now={useNow()} codes={codes} testID={testID} />;
}
