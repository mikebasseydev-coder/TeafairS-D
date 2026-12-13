// The STOCKIST's reads (B8b, migration 20261215120200): parsed, keeping only
// what the screens show. An order by its TR- reference, the shop's name and
// address, its lines and stage; never a phone (the shop's number comes only
// from get_active_delivery_contact, on demand) and never the delivery code.
import { z } from "zod";
import type { AppError } from "@/shared/network/errors";

const money = z.union([z.string(), z.number()]).transform((v) => String(v));
const num = z.union([z.string(), z.number()]).transform((v) => Number(v));

const DepotRow = z.object({ id: z.string().uuid(), name: z.string(), territory: z.string().nullable() });
export type Depot = z.infer<typeof DepotRow>;

const Line = z.object({ sku_code: z.string(), product_name: z.string().nullable(), size_label: z.string().nullable(), qty: num });

export const TRADE_STAGES = ["NEW", "CONFIRMED", "IN_TRANSIT", "DELIVERED", "REFUSED"] as const;
export type TradeStage = (typeof TRADE_STAGES)[number];

const OrderRow = z.object({
  order_id: z.string().uuid(),
  reference: z.string(),
  shop_name: z.string(),
  address: z.string().nullable(),
  territory: z.string().nullable(),
  settlement_method: z.enum(["CASH_ON_DELIVERY", "TRANSFER_ON_DELIVERY"]),
  total_amount: money,
  placed_at: z.string(),
  owner_email_on_file: z.boolean(),
  lines: z.array(Line),
  status: z.enum(TRADE_STAGES),
  confirmed_at: z.string().nullable(),
  dispatched_at: z.string().nullable(),
  tracking_reference: z.string().nullable(),
  code_sent_at: z.string().nullable(),
  code_attempts_remaining: z.number().int(),
  code_locked_until: z.string().nullable(),
  closed_at: z.string().nullable(),
  refusal_reason: z.string().nullable(),
});
export type TradeOrder = z.infer<typeof OrderRow>;

const Orders = z.object({
  depots: z.array(DepotRow),
  to_confirm: z.array(OrderRow),
  to_dispatch: z.array(OrderRow),
  in_transit: z.array(OrderRow),
  closed_today: z.array(OrderRow),
});
export type StockistOrders = z.infer<typeof Orders>;

export function parseOrders(raw: unknown): StockistOrders {
  return Orders.parse(raw);
}

const StockItem = z.object({
  warehouse_id: z.string().uuid(),
  sku_code: z.string(),
  product_name: z.string(),
  size_label: z.string().nullable(),
  carton_units: z.number().int().nullable(),
  on_hand: num,
  reserved: num,
  available: num,
  nearest_expiry: z.string().nullable(),
  state: z.enum(["out", "low", "in_stock"]),
});
export type StockRow = z.infer<typeof StockItem>;

const Stock = z.object({ items: z.array(StockItem) });
export type StockistStock = z.infer<typeof Stock>;

export function parseStock(raw: unknown): StockistStock {
  return Stock.parse(raw);
}

const Today = z.object({
  depots: z.array(DepotRow),
  to_confirm: num,
  to_dispatch: num,
  in_transit: num,
  in_transit_value: money,
  delivered_today: num,
  delivered_today_value: money,
  refused_today: num,
  stock: z.object({ products: num, low: num, out: num }),
});
export type StockistToday = z.infer<typeof Today>;

export function parseToday(raw: unknown): StockistToday {
  return Today.parse(raw);
}

const Contact = z.object({ order_id: z.string().uuid(), shop_name: z.string(), contact_phone: z.string().nullable() });
export type DeliveryContact = z.infer<typeof Contact>;

export function parseContact(raw: unknown): DeliveryContact {
  return Contact.parse(raw);
}

export const SETTLEMENT_WORDS: Record<TradeOrder["settlement_method"], string> = {
  CASH_ON_DELIVERY: "Cash on delivery",
  TRANSFER_ON_DELIVERY: "Transfer on delivery",
};

/** A delivery code is the six digits the shop owner reads from their email. */
export function isTradeCode(s: string): boolean {
  return /^\d{6}$/.test(s);
}

/** A refusal reason the database accepts (5 to 300 characters, trimmed). */
export function reasonRefusal(s: string): string | null {
  const t = s.trim();
  if (t.length < 5) return "Say why in a few words (at least 5 characters).";
  if (t.length > 300) return "Keep the reason under 300 characters.";
  return null;
}

export type CodeWords = { words: string; tone: "success" | "warning" | "danger"; canConfirm: boolean };

/** Where the owner's code stands, in words, and whether a code may be tried now. */
export function tradeCodeState(o: Pick<TradeOrder, "code_sent_at" | "code_locked_until">, now: number): CodeWords {
  if (o.code_locked_until && Date.parse(o.code_locked_until) > now) {
    const min = Math.max(1, Math.ceil((Date.parse(o.code_locked_until) - now) / 60_000));
    return { words: `Locked for ${min} min after wrong codes`, tone: "danger", canConfirm: false };
  }
  if (!o.code_sent_at) return { words: "Code not sent: send a new one", tone: "warning", canConfirm: true };
  return { words: "Owner has the code by email", tone: "success", canConfirm: true };
}

/** Every order on the Orders tab with its stage now, by order id. */
export function stagesOf(v: StockistOrders | null): Record<string, TradeStage> {
  const out: Record<string, TradeStage> = {};
  if (!v) return out;
  for (const o of [...v.to_confirm, ...v.to_dispatch, ...v.in_transit, ...v.closed_today]) out[o.order_id] = o.status;
  return out;
}

/**
 * The notes still true: each was written at one stage of its order ("Confirm
 * queued" on a new order), and is dropped once the order has moved on or
 * left the list, so a stale "queued" line never sits on the next card.
 */
export function currentNotes<N>(notes: Record<string, (N & { stage: TradeStage }) | undefined>, v: StockistOrders | null): Record<string, N | undefined> {
  const now = stagesOf(v);
  const out: Record<string, N | undefined> = {};
  for (const [id, n] of Object.entries(notes)) if (n && now[id] === n.stage) out[id] = n;
  return out;
}

/** A phone number for a tel: link: digits and a leading + only. */
export function telHref(phone: string): string {
  return `tel:${phone.replace(/[^\d+]/g, "")}`;
}

/** A refusal in words: the gateway's and the database's copy as they are; a lost connection says so. */
export function stockistRefusal(e: AppError): string {
  if (e.code === "NETWORK") return "No connection. Try again when this phone is back online.";
  if (e.code === "WRONG_CODE") {
    const left = (e.details as { attempts_remaining?: number | null } | null)?.attempts_remaining;
    return typeof left === "number" ? `That code is not right. ${left} ${left === 1 ? "try" : "tries"} left.` : e.message;
  }
  return e.message;
}
