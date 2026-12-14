// The premise retailer's reads and writes (B9). Reads are live. An order goes
// through the offline queue (Spec B §8): its key is made at enqueue and reused
// on every resend, so an order typed with no signal is placed once. A cancel
// is online only, a fresh key per try (Finance may clear it meanwhile).
import { z } from "zod";
import type { Result } from "@/shared/network/errors";
import { newIdempotencyKey } from "@/shared/network/idempotency";
import { enqueue } from "@/shared/network/queue/engine";
import { registerQueueable } from "@/shared/network/queue/registry";
import { rpc } from "@/shared/network/rpc";
import {
  FULFILMENT_MODES,
  MODE_WORDS,
  parsePremiseCatalogue,
  parseResellerHome,
  parseResellerOrders,
  type FulfilmentMode,
  type PremiseCatalogue,
  type ResellerHome,
  type ResellerOrder,
} from "./reseller-reply";

const PlaceSchema = z.object({
  p_lines: z.array(z.object({ sku_code: z.string().min(1).max(40), qty: z.number().int().positive() })).min(1).max(50),
  p_mode: z.enum(FULFILMENT_MODES),
  p_shop_id: z.string().uuid().nullable(),
  p_settlement: z.literal("BANK_TRANSFER"),
});
registerQueueable({ kind: "rpc", operation: "place_premise_order", schema: PlaceSchema });

const BAD_REPLY = { code: "BAD_REPLY", http: 0, message: "The reply could not be read.", details: null, class: "business", terminal: true } as const;

function parsed<T>(r: Result<unknown>, parse: (raw: unknown) => T): Result<T> {
  if (!r.ok) return r;
  try {
    return { ok: true, data: parse(r.data) };
  } catch {
    return { ok: false, error: { ...BAD_REPLY } };
  }
}

export async function readResellerHome(): Promise<Result<ResellerHome>> {
  return parsed(await rpc("get_reseller_home", {}), parseResellerHome);
}

export async function readResellerOrders(): Promise<Result<ResellerOrder[]>> {
  return parsed(await rpc("get_reseller_orders", {}), parseResellerOrders);
}

export async function readPremiseCatalogue(): Promise<Result<PremiseCatalogue>> {
  return parsed(await rpc("get_premise_catalogue", {}), parsePremiseCatalogue);
}

export function queuePremiseOrder(o: { lines: { sku_code: string; qty: number }[]; mode: FulfilmentMode; shopId: string | null; totalWords: string }): string {
  return enqueue(
    "place_premise_order",
    { p_lines: o.lines, p_mode: o.mode, p_shop_id: o.mode === "SHOP_PICKUP" ? o.shopId : null, p_settlement: "BANK_TRANSFER" },
    { label: `Order · ${MODE_WORDS[o.mode].label}`, preview: `${o.totalWords} · bank transfer first` },
  );
}

export function cancelPremiseOrder(orderId: string): Promise<Result<unknown>> {
  return rpc("cancel_premise_order", { p_idempotency_key: newIdempotencyKey(), p_order_id: orderId });
}
