// The DSA's (and DSM's) premise retailer workspace (B9, 2026-12-14), parsed:
// the retailers they supervise with their premises and paired shops, the
// verified shop owners in their territory to pair with, their retailers'
// orders, and the commission earned once each code is verified. Territories
// only (no districts). Names and money only: never a phone.
import { z } from "zod";
import type { AppError } from "@/shared/network/errors";

const money = z.union([z.string(), z.number()]).transform((v) => String(v));
const num = z.union([z.string(), z.number()]).transform((v) => Number(v));

export const PREMISE_KINDS = ["SHOP", "MALL", "SCHOOL", "OFFICE", "MARKET", "HOSPITAL", "OTHER"] as const;
export type PremiseKind = (typeof PREMISE_KINDS)[number];

export const KIND_LABELS: Record<PremiseKind, string> = {
  SHOP: "Shop",
  MALL: "Mall",
  SCHOOL: "School",
  OFFICE: "Office",
  MARKET: "Market",
  HOSPITAL: "Hospital",
  OTHER: "Other",
};

const Pairing = z.object({ pairing_id: z.string().uuid(), shop_id: z.string().uuid(), shop_name: z.string(), address: z.string().nullable() });
export type RetailerPairing = z.infer<typeof Pairing>;

const Retailer = z.object({
  tenant_user_id: z.string().uuid(),
  retailer_name: z.string().nullable(),
  member_status: z.string(),
  premise_id: z.string().uuid(),
  premise_name: z.string(),
  premise_kind: z.enum(PREMISE_KINDS),
  address: z.string(),
  territory: z.string().nullable(),
  dsa_member_id: z.string().uuid(),
  dsa_name: z.string().nullable(),
  pairings: z.array(Pairing),
});
export type PremiseRetailer = z.infer<typeof Retailer>;

const Shop = z.object({ shop_id: z.string().uuid(), shop_name: z.string(), address: z.string().nullable(), territory_id: z.string().uuid() });
export type PairableShop = z.infer<typeof Shop>;

const Order = z.object({
  order_id: z.string().uuid(),
  reference: z.string(),
  fulfilment_mode: z.enum(["SHOP_PICKUP", "STOCKIST_PICKUP", "DIRECT_DISPATCH"]),
  stage: z.string(),
  total_amount: money,
  placed_at: z.string(),
  premise_name: z.string().nullable(),
  location: z.string().nullable(),
  units: num,
  attribution_status: z.enum(["PENDING", "EARNED", "VOID"]).nullable(),
  my_commission: money.nullable(),
});
export type TeamOrder = z.infer<typeof Order>;

const Workspace = z.object({
  role: z.enum(["DSA", "DSM"]),
  dsas: z.array(z.object({ tenant_user_id: z.string().uuid(), name: z.string().nullable(), territory: z.string().nullable() })),
  retailers: z.array(Retailer),
  shops: z.array(Shop),
  orders: z.array(Order),
  earnings: z.object({ pending: money, earned: money, pending_value: money, earned_value: money, orders_earned: num }),
});
export type DsaWorkspace = z.infer<typeof Workspace>;

export const parseDsaWorkspace = (raw: unknown): DsaWorkspace => Workspace.parse(raw);

export const MODE_LABELS: Record<TeamOrder["fulfilment_mode"], string> = {
  SHOP_PICKUP: "Shop pickup",
  STOCKIST_PICKUP: "Depot pickup",
  DIRECT_DISPATCH: "Direct dispatch",
};

const STAGE_LABELS: Record<string, string> = {
  AWAITING_FINANCE: "Awaiting Finance",
  AWAITING_RELEASE: "Awaiting release",
  AWAITING_FULFILMENT: "Paid: being prepared",
  CONFIRMED: "Confirmed",
  READY_FOR_PICKUP: "Ready for pickup",
  IN_TRANSIT: "On the way",
  COMPLETED: "Completed",
  CANCELLED: "Cancelled",
};
export const stageLabel = (s: string) => STAGE_LABELS[s] ?? s;

/** Shops a retailer may still pair with: in its territory and not paired already. */
export function shopsToPair(w: DsaWorkspace, r: PremiseRetailer): PairableShop[] {
  const paired = new Set(r.pairings.map((p) => p.shop_id));
  return w.shops.filter((s) => !paired.has(s.shop_id));
}

export type RegisterDraft = { contact: string; premiseName: string; kind: PremiseKind | null; address: string; dsaMemberId: string | null };

export const EMPTY_REGISTER: RegisterDraft = { contact: "", premiseName: "", kind: null, address: "", dsaMemberId: null };

/** Why the registration cannot be sent yet, or null. A DSM names the DSA. */
export function registerRefusal(d: RegisterDraft, role: "DSA" | "DSM"): string | null {
  const contact = d.contact.trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact) && !/^\+?\d{10,14}$/.test(contact)) return "Type the retailer's verified email (or phone).";
  if (d.premiseName.trim().length < 2) return "Name the premise.";
  if (!d.kind) return "Choose the kind of premise.";
  if (d.address.trim().length < 5) return "Type the premise's address.";
  if (role === "DSM" && !d.dsaMemberId) return "Choose the DSA who will supervise this retailer.";
  return null;
}

/** A refusal in words: the database's own copy; a lost connection says so. */
export function dsaRefusal(e: AppError): string {
  if (e.code === "NETWORK") return "No connection. Try again when this phone is back online.";
  return e.message;
}
