// The consignment reads and writes (B8d). Reads are live and uncached. The
// three writes (release, run, sign off) are online only, each with a fresh
// key per try: a release must never wait in a phone while a second logistics
// manager releases the same order, and a sign-off reads what was on screen.
import type { Result } from "@/shared/network/errors";
import { newIdempotencyKey } from "@/shared/network/idempotency";
import { rpc } from "@/shared/network/rpc";
import { parseCob, parseInventory, type StockistCob, type StockistInventory } from "./consignment-reply";

const BAD_REPLY = { code: "BAD_REPLY", http: 0, message: "The reply could not be read.", details: null, class: "business", terminal: true } as const;

async function read<T>(name: "get_stockist_inventory" | "get_stockist_cob", args: Record<string, unknown>, parse: (raw: unknown) => T): Promise<Result<T>> {
  const r = await rpc(name, args as never);
  if (!r.ok) return r;
  try {
    return { ok: true, data: parse(r.data) };
  } catch {
    return { ok: false, error: { ...BAD_REPLY } };
  }
}

export function readInventory(): Promise<Result<StockistInventory>> {
  return read("get_stockist_inventory", {}, parseInventory);
}

export function readCob(businessDate: string | null): Promise<Result<StockistCob>> {
  return read("get_stockist_cob", businessDate ? { p_business_date: businessDate } : {}, parseCob);
}

export function releaseStock(orderId: string): Promise<Result<unknown>> {
  return rpc("approve_trade_stock_release", { p_idempotency_key: newIdempotencyKey(), p_order_id: orderId });
}

export function runCob(businessDate: string): Promise<Result<unknown>> {
  return rpc("run_daily_stockist_cob_reconciliation", { p_idempotency_key: newIdempotencyKey(), p_business_date: businessDate });
}

export function signOffCob(reconciliationId: string, note: string): Promise<Result<unknown>> {
  const n = note.trim();
  return rpc("sign_off_stockist_cob", { p_idempotency_key: newIdempotencyKey(), p_reconciliation_id: reconciliationId, p_note: n.length ? n : null } as never);
}
