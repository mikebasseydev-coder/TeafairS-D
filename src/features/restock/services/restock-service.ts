// The restock home's two reads, both under the user's JWT; no tenant or shop
// is sent: the database takes the tenant from the JWT, checks the membership
// live and finds the caller's own shops.
//  - active orders: PostgREST, live and uncached (the order on its way);
//  - buy again and invoices: the restock-read gateway (60 s cache, after the
//    live membership check). The app never calls get_buyer_restock directly.
import type { Result } from "@/shared/network/errors";
import { gateway } from "@/shared/network/gateway";
import { rpc } from "@/shared/network/rpc";
import { parseActive, parseRestock, type ActiveView, type RestockView } from "./restock-reply";

export async function readActiveOrders(): Promise<Result<ActiveView>> {
  const r = await rpc("get_buyer_active_orders", {});
  return r.ok ? { ok: true, data: parseActive(r.data) } : r;
}

export async function readRestock(): Promise<Result<RestockView>> {
  const r = await gateway("restock-read", {});
  return r.ok ? { ok: true, data: parseRestock(r.data) } : r;
}
