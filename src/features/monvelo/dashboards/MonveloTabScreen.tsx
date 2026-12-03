// The Monvelo tab (B4b): live, uncached reads per role. ZSA and ASA get the
// field dashboard, the TM the territory's portfolio and oversight, CSM and
// TENANT_ADMIN the tenant's portfolio. The read key carries the tenant, so a
// switch starts afresh and never shows the previous tenant's figures.
import { useCallback, useEffect, useState } from "react";
import { useActiveRole, useClaims } from "@/features/auth";
import { useLiveRead } from "../common/live-read";
import { readFieldDashboard, readPortfolio, readTmOversight } from "../common/services";
import { FieldScreenView, PortfolioScreenView, TmScreenView, type MonveloPeriod } from "./MonveloViews";

export const MONVELO_DASHBOARD_ROLES = ["ZSA", "ASA", "TM", "CLIENT_SERVICE_MANAGER", "TENANT_ADMIN"] as const;

function useNow(intervalMs = 10_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}

function FieldTab() {
  const { activeTenantId } = useClaims();
  const read = useLiveRead(activeTenantId ? `field:${activeTenantId}` : null, readFieldDashboard);
  return <FieldScreenView read={read} now={useNow()} testID="tab-monvelo" />;
}

function PortfolioTab({ tm }: { tm: boolean }) {
  const { activeTenantId } = useClaims();
  const [period, setPeriod] = useState<MonveloPeriod>("30");
  const days = Number(period);
  const loadPortfolio = useCallback(() => readPortfolio(days), [days]);
  const loadOversight = useCallback(() => readTmOversight(days), [days]);
  const key = activeTenantId ? `${activeTenantId}:${days}` : null;
  const read = useLiveRead(key ? `portfolio:${key}` : null, loadPortfolio);
  const oversight = useLiveRead(tm && key ? `oversight:${key}` : null, loadOversight);
  const now = useNow();
  return tm ? (
    <TmScreenView read={read} oversight={oversight} now={now} period={period} onPeriod={setPeriod} testID="tab-monvelo" />
  ) : (
    <PortfolioScreenView read={read} now={now} period={period} onPeriod={setPeriod} testID="tab-monvelo" />
  );
}

export function MonveloTabScreen() {
  const role = useActiveRole();
  if (role === "ZSA" || role === "ASA") return <FieldTab />;
  return <PortfolioTab tm={role === "TM"} />;
}
