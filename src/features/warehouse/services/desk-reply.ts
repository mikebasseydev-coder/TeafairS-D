// The fulfilment desks' reads, parsed (B8b, B8c): the STOCKIST's depot
// (get_stockist_*) and the logistics manager's Central/Regional warehouses
// (get_warehouse_*), into one model the screens share. An order by its TR-
// reference, the shop's name and address, its lines and stage; never a phone
// (the shop's number comes only from get_active_delivery_contact, on demand)
// and never the delivery code. B8c adds the payment gate: a bank transfer
// waits, read-only, until Finance clears it.
import { z } from "zod";
import type { AppError } from "@/shared/network/errors";

/** depot: a STOCKIST's depot; warehouse: the LM's Central/Regional warehouses. */
export type Desk = "depot" | "warehouse";

const money = z.union([z.string(), z.number()]).transform((v) => String(v));
const num = z.union([z.string(), z.number()]).transform((v) => Number(v));

const SiteRow = z.object({ id: z.string().uuid(), name: z.string(), territory: z.string().nullable().optional().transform((v) => v ?? null) });
export type Site = z.infer<typeof SiteRow>;

const Line = z.object({ sku_code: z.string(), product_name: z.string().nullable(), size_label: z.string().nullable(), qty: num });

// B8d: AWAITING_RELEASE, a depot order Finance cleared that waits for the logistics release
export const TRADE_STAGES = ["AWAITING_FINANCE", "AWAITING_RELEASE", "NEW", "CONFIRMED", "IN_TRANSIT", "DELIVERED", "REFUSED"] as const;
export type TradeStage = (typeof TRADE_STAGES)[number];

export const TRADE_SETTLEMENTS = ["CASH_ON_DELIVERY", "TRANSFER_ON_DELIVERY", "BANK_TRANSFER"] as const;

const OrderRow = z.object({
  order_id: z.string().uuid(),
  reference: z.string(),
  shop_name: z.string(),
  address: z.string().nullable(),
  territory: z.string().nullable(),
  settlement_method: z.enum(TRADE_SETTLEMENTS),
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
  // B8c, the warehouse only
  warehouse: z.string().nullable().optional().transform((v) => v ?? null),
  payment_cleared: z.boolean().optional().transform((v) => v ?? false),
  cleared_at: z.string().nullable().optional().transform((v) => v ?? null),
  transfer_reference: z.string().nullable().optional().transform((v) => v ?? null),
  // B8d, the depot: the two gates
  stock_released: z.boolean().optional().transform((v) => v ?? false),
  // B9: a premise retailer's order (no shop): collected at the depot or dispatched to the premise
  customer_kind: z.enum(["SHOP", "PREMISE"]).nullable().optional().transform((v) => v ?? "SHOP"),
  fulfilment_mode: z.enum(["SHOP_PICKUP", "STOCKIST_PICKUP", "DIRECT_DISPATCH"]).nullable().optional().transform((v) => v ?? null),
});
export type TradeOrder = z.infer<typeof OrderRow>;

/** A Monvelo order at the warehouse: shown, never acted on here (A6 dispatches it). */
const MonveloRow = z.object({
  order_id: z.string().uuid(),
  reference: z.string(),
  shop_name: z.string(),
  territory: z.string().nullable(),
  warehouse: z.string().nullable(),
  total_amount: money,
  placed_at: z.string(),
  status: z.string(),
});
export type MonveloOrderRow = z.infer<typeof MonveloRow>;

export type DeskOrders = {
  sites: Site[];
  awaiting_finance: TradeOrder[];
  to_confirm: TradeOrder[];
  to_dispatch: TradeOrder[];
  in_transit: TradeOrder[];
  closed_today: TradeOrder[];
  monvelo: MonveloOrderRow[];
};

const Orders = z.object({
  depots: z.array(SiteRow).optional(),
  warehouses: z.array(SiteRow).optional(),
  awaiting_finance: z.array(OrderRow).optional().transform((v) => v ?? []),
  to_confirm: z.array(OrderRow),
  to_dispatch: z.array(OrderRow),
  in_transit: z.array(OrderRow),
  closed_today: z.array(OrderRow),
  monvelo: z.array(MonveloRow).optional().transform((v) => v ?? []),
});

export function parseOrders(raw: unknown): DeskOrders {
  const o = Orders.parse(raw);
  return {
    sites: o.warehouses ?? o.depots ?? [],
    awaiting_finance: o.awaiting_finance,
    to_confirm: o.to_confirm,
    to_dispatch: o.to_dispatch,
    in_transit: o.in_transit,
    closed_today: o.closed_today,
    monvelo: o.monvelo,
  };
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

const Stock = z.object({ items: z.array(StockItem), warehouses: z.array(SiteRow).optional() });
export type DeskStock = { items: StockRow[]; sites: Site[] };

export function parseStock(raw: unknown): DeskStock {
  const s = Stock.parse(raw);
  return { items: s.items, sites: s.warehouses ?? [] };
}

const Today = z.object({
  depots: z.array(SiteRow).optional(),
  warehouses: z.array(SiteRow).optional(),
  awaiting_finance: num.optional(),
  to_confirm: num,
  to_dispatch: num,
  in_transit: num,
  in_transit_value: money,
  delivered_today: num,
  delivered_today_value: money.optional(),
  refused_today: num.optional(),
  dispatched_today: num.optional(),
  open_monvelo: num.optional(),
  // B8d: the depot's SLA handling fees earned today
  fees_today: money.optional(),
  stock: z.object({ products: num, low: num, out: num }),
});
export type DeskToday = {
  sites: Site[];
  awaiting_finance: number;
  to_confirm: number;
  to_dispatch: number;
  in_transit: number;
  in_transit_value: string;
  delivered_today: number;
  delivered_today_value: string | null;
  refused_today: number;
  dispatched_today: number;
  open_monvelo: number;
  fees_today: string | null;
  stock: { products: number; low: number; out: number };
};

export function parseToday(raw: unknown): DeskToday {
  const t = Today.parse(raw);
  return {
    sites: t.warehouses ?? t.depots ?? [],
    awaiting_finance: t.awaiting_finance ?? 0,
    to_confirm: t.to_confirm,
    to_dispatch: t.to_dispatch,
    in_transit: t.in_transit,
    in_transit_value: t.in_transit_value,
    delivered_today: t.delivered_today,
    delivered_today_value: t.delivered_today_value ?? null,
    refused_today: t.refused_today ?? 0,
    dispatched_today: t.dispatched_today ?? 0,
    open_monvelo: t.open_monvelo ?? 0,
    fees_today: t.fees_today ?? null,
    stock: t.stock,
  };
}

const Contact = z.object({ order_id: z.string().uuid(), shop_name: z.string(), contact_phone: z.string().nullable() });
export type DeliveryContact = z.infer<typeof Contact>;

export function parseContact(raw: unknown): DeliveryContact {
  return Contact.parse(raw);
}

export const SETTLEMENT_WORDS: Record<TradeOrder["settlement_method"], string> = {
  CASH_ON_DELIVERY: "Cash on delivery",
  TRANSFER_ON_DELIVERY: "Transfer on delivery",
  BANK_TRANSFER: "Bank transfer first",
};

/** A Monvelo order's state in words, from the order alone. */
export function monveloWords(status: string): string {
  switch (status) {
    case "PENDING":
      return "Waiting for its funding";
    case "PAID":
      return "Funded";
    case "IN_TRANSIT":
      return "On the road";
    case "DELIVERED":
      return "Delivered";
    default:
      return status;
  }
}

/** Whether an order may be refused at the desk: a paid bank transfer never is (Finance refunds it). */
export function canRefuse(o: Pick<TradeOrder, "settlement_method">): boolean {
  return o.settlement_method !== "BANK_TRANSFER";
}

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
export function stagesOf(v: DeskOrders | null): Record<string, TradeStage> {
  const out: Record<string, TradeStage> = {};
  if (!v) return out;
  for (const o of [...v.awaiting_finance, ...v.to_confirm, ...v.to_dispatch, ...v.in_transit, ...v.closed_today]) out[o.order_id] = o.status;
  return out;
}

/**
 * The notes still true: each was written at one stage of its order ("Confirm
 * queued" on a new order), and is dropped once the order has moved on or
 * left the list, so a stale "queued" line never sits on the next card.
 */
export function currentNotes<N>(notes: Record<string, (N & { stage: TradeStage }) | undefined>, v: DeskOrders | null): Record<string, N | undefined> {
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
export function deskRefusal(e: AppError): string {
  if (e.code === "NETWORK") return "No connection. Try again when this phone is back online.";
  if (e.code === "WRONG_CODE") {
    const left = (e.details as { attempts_remaining?: number | null } | null)?.attempts_remaining;
    return typeof left === "number" ? `That code is not right. ${left} ${left === 1 ? "try" : "tries"} left.` : e.message;
  }
  return e.message;
}
