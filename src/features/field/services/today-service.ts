// The Today read (B4c), through PostgREST under the user's JWT. No tenant,
// zone or area is sent: the database takes the tenant from the JWT, checks the
// membership live (ZSA or ASA, ACTIVE) and decides the scope.
import type { Result } from "@/shared/network/errors";
import { rpc } from "@/shared/network/rpc";
import { parseToday, type TodayView } from "./today-reply";

export async function readFieldToday(): Promise<Result<TodayView>> {
  const r = await rpc("get_field_agent_today", {});
  return r.ok ? { ok: true, data: parseToday(r.data) } : r;
}
