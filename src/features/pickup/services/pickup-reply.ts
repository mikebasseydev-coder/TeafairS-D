// The shop owner's pickup counter and stock credit (B9, 2026-12-14), parsed.
// A premise retailer paired with the shop collects a paid order from the
// shop's own shelf: the owner puts it on the counter (the collector's 6-digit
// code goes to their email), then types the code the collector reads out.
// Only then is the shop credited 100% of the wholesale value as stock credit
// plus the handling fee, redeemable on its own bank transfer restock order.
// Names and money only: never a phone.
import { z } from "zod";
import type { AppError } from "@/shared/network/errors";

const money = z.union([z.string(), z.number()]).transform((v) => String(v));
const num = z.union([z.string(), z.number()]).transform((v) => Number(v));

export const PICKUP_STAGES = [
  "AWAITING_FINANCE",
  "AWAITING_RELEASE",
  "AWAITING_FULFILMENT",
  "CONFIRMED",
  "READY_FOR_PICKUP",
  "IN_TRANSIT",
  "COMPLETED",
  "CANCELLED",
] as const;
export type PickupStage = (typeof PICKUP_STAGES)[number];

const Line = z.object({ sku_code: z.string(), product_name: z.string().nullable(), size_label: z.string().nullable(), qty: num });

const Pickup = z.object({
  order_id: z.string().uuid(),
  reference: z.string(),
  shop_id: z.string().uuid(),
  shop_name: z.string(),
  collector: z.string().nullable(),
  stage: z.enum(PICKUP_STAGES),
  payment_cleared: z.boolean(),
  units: num,
  goods_value: money,
  handling_fee: money,
  lines: z.array(Line),
  placed_at: z.string(),
  ready_at: z.string().nullable(),
  code_attempts_remaining: z.number().int(),
  code_locked_until: z.string().nullable(),
  collected_at: z.string().nullable(),
  credited: money,
});
export type ShopPickup = z.infer<typeof Pickup>;

const Credit = z.object({
  shop_id: z.string().uuid(),
  shop_name: z.string(),
  stock_replacement: money,
  handling: money,
  redeemed: money,
  available: money,
});
export type ShopCredit = z.infer<typeof Credit>;

const Redeemable = z.object({
  order_id: z.string().uuid(),
  reference: z.string(),
  shop_id: z.string().uuid(),
  total_amount: money,
  credit_applied: money,
  to_pay: money,
  placed_at: z.string(),
});
export type RedeemableOrder = z.infer<typeof Redeemable>;

const Schema = z.object({
  handling_fee_per_unit: money,
  paired: z.boolean(),
  pickups: z.array(Pickup),
  credits: z.array(Credit),
  redeemable: z.array(Redeemable),
});
export type ShopPickups = z.infer<typeof Schema>;

export function parsePickups(raw: unknown): ShopPickups {
  return Schema.parse(raw);
}

export type PickupState = {
  tone: "neutral" | "info" | "warning" | "success" | "danger";
  words: string;
  /** Paid and not yet on the counter: the owner may put it there. */
  canReady: boolean;
  /** On the counter, code not locked: the owner may type the collector's code. */
  canConfirm: boolean;
};

export function pickupState(p: ShopPickup, now: number = Date.now()): PickupState {
  const locked = !!p.code_locked_until && Date.parse(p.code_locked_until) > now;
  switch (p.stage) {
    case "AWAITING_FINANCE":
      return { tone: "warning", words: "Awaiting Finance", canReady: false, canConfirm: false };
    case "AWAITING_FULFILMENT":
    case "AWAITING_RELEASE":
    case "CONFIRMED":
      return { tone: "info", words: "Paid: hand over from your shelf", canReady: true, canConfirm: false };
    case "READY_FOR_PICKUP":
    case "IN_TRANSIT":
      return locked
        ? { tone: "danger", words: "Code locked for now", canReady: false, canConfirm: false }
        : { tone: "info", words: "On the counter", canReady: false, canConfirm: true };
    case "COMPLETED":
      return { tone: "success", words: "Collected", canReady: false, canConfirm: false };
    case "CANCELLED":
      return { tone: "neutral", words: "Cancelled", canReady: false, canConfirm: false };
  }
}

export const isPickupCode = (s: string) => /^\d{6}$/.test(s);

/** The shop's credit line, or zeros when it has none yet. */
export function creditFor(v: ShopPickups, shopId: string): ShopCredit {
  return (
    v.credits.find((c) => c.shop_id === shopId) ?? { shop_id: shopId, shop_name: "", stock_replacement: "0", handling: "0", redeemed: "0", available: "0" }
  );
}

/** The total available across the owner's shops. */
export function totalAvailable(v: ShopPickups): number {
  return v.credits.reduce((s, c) => s + Number(c.available), 0);
}

/** A refusal in words: a wrong code says how many tries are left; a lost connection says so. */
export function pickupRefusal(e: AppError): string {
  if (e.code === "NETWORK") return "No connection. Try again when this phone is back online.";
  if (e.code === "WRONG_CODE") {
    const left = (e.details as { attempts_remaining?: number | null } | null)?.attempts_remaining;
    return typeof left === "number" ? `That code is not right. ${left} ${left === 1 ? "try" : "tries"} left.` : e.message;
  }
  return e.message;
}
