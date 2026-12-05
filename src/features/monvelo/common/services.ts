// The three live Monvelo reads (Spec B §6.2), through PostgREST under the
// user's JWT. No tenant id is sent: the database takes it from the JWT and
// checks the membership live.
import { rpc } from "@/shared/network/rpc";
import type { Result } from "@/shared/network/errors";
import { parseField, parseOversight, parsePortfolio, type FieldView, type OversightView, type PortfolioView } from "./replies";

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
