// The catalogue's reads and its one write (B7). Reads are live through
// get_trade_catalogue and get_field_order_shops. The order goes through the
// offline queue (Spec B §8): its key is made at enqueue and reused on every
// resend, so an order typed in a market with no signal is placed once when the
// phone reconnects. A refusal (stock, a pack rule, the state) is terminal and
// lands in Needs attention with the database's own words.
import { z } from "zod";
import type { Result } from "@/shared/network/errors";
import { enqueue } from "@/shared/network/queue/engine";
import { registerQueueable } from "@/shared/network/queue/registry";
import { rpc } from "@/shared/network/rpc";
import { SETTLEMENTS, parseCatalogue, parseShops, type Catalogue, type OrderShop, type Settlement } from "./catalogue-reply";

export { SETTLEMENTS, type Settlement };

export const SETTLEMENT_WORDS: Record<Settlement, { label: string; sub: string }> = {
  CASH_ON_DELIVERY: { label: "Cash on delivery", sub: "The shop pays the driver in cash" },
  TRANSFER_ON_DELIVERY: { label: "Transfer on delivery", sub: "The shop pays by bank transfer at delivery" },
  // B8c/B8d: a warehouse or depot ships only once Finance has cleared the transfer (on delivery: older orders only)
  BANK_TRANSFER: { label: "Bank transfer first", sub: "The shop pays Teafair first; it ships once Finance confirms the transfer" },
  MONVELO: { label: "Monvelo trade credit", sub: "A POS partner funds it; the shop repays later" },
};

const OrderSchema = z.object({
  p_shop_id: z.string().uuid(),
  p_lines: z.array(z.object({ sku_code: z.string().min(1).max(40), qty: z.number().int().positive() })).min(1).max(50),
  p_territory_id: z.string().uuid().nullable(),
  p_settlement: z.enum(SETTLEMENTS),
});
registerQueueable({ kind: "rpc", operation: "place_trade_order", schema: OrderSchema });

function parsed<T>(r: Result<unknown>, parse: (raw: unknown) => T): Result<T> {
  if (!r.ok) return r;
  try {
    return { ok: true, data: parse(r.data) };
  } catch {
    return { ok: false, error: { code: "BAD_REPLY", http: 0, message: "The reply could not be read.", details: null, class: "business", terminal: true } };
  }
}

export async function readCatalogue(shopId: string | null): Promise<Result<Catalogue>> {
  return parsed(await rpc("get_trade_catalogue", { p_shop_id: shopId ?? undefined }), parseCatalogue);
}

export async function readOrderShops(): Promise<Result<OrderShop[]>> {
  return parsed(await rpc("get_field_order_shops", {}), parseShops);
}

export type QueuedOrder = {
  shop: OrderShop;
  lines: { sku_code: string; qty: number }[];
  settlement: Settlement;
  /** A ZSA names the shop's territory; an ASA sells in their own (the server checks both). */
  namesTerritory: boolean;
  totalWords: string;
};

/** Queues the order; returns its key, which a Monvelo request names to follow it. */
export function queueOrder(o: QueuedOrder): string {
  return enqueue(
    "place_trade_order",
    {
      p_shop_id: o.shop.id,
      p_lines: o.lines,
      p_territory_id: o.namesTerritory ? o.shop.territory_id : null,
      p_settlement: o.settlement,
    },
    { label: `Order for ${o.shop.name}`, preview: `${o.totalWords} · ${SETTLEMENT_WORDS[o.settlement].label}` },
  );
}
