// The three live Monvelo reads (Spec B §6.2), through PostgREST under the
// user's JWT. No tenant id is sent: the database takes it from the JWT and
// checks the membership live.
import { rpc } from "@/shared/network/rpc";
import type { Result } from "@/shared/network/errors";
import {
  parseDecisions,
  parseField,
  parseOversight,
  parsePortfolio,
  type FieldView,
  type OversightView,
  type PendingDecisions,
  type PortfolioView,
} from "./replies";

function map<A, B>(r: Result<A>, f: (a: A) => B): Result<B> {
  return r.ok ? { ok: true, data: f(r.data) } : r;
}

export async function readFieldDashboard(): Promise<Result<FieldView>> {
  return map(await rpc("get_monvelo_field_dashboard", {}), parseField);
}

export async function readTmOversight(days: number): Promise<Result<OversightView>> {
  return map(await rpc("get_monvelo_tm_oversight", { p_days: days }), parseOversight);
}

export async function readPortfolio(days: number): Promise<Result<PortfolioView>> {
  return map(await rpc("get_monvelo_portfolio", { p_days: days }), parsePortfolio);
}

/** B6: one count for the account strip; counts only. */
export async function readPendingDecisions(): Promise<Result<PendingDecisions>> {
  const r = await rpc("get_monvelo_pending_decisions", {});
  if (!r.ok) return r;
  try {
    return { ok: true, data: parseDecisions(r.data) };
  } catch {
    return { ok: false, error: { code: "BAD_REPLY", http: 0, message: "The reply could not be read.", details: null, class: "business", terminal: true } };
  }
}
