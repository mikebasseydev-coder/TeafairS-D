// The `dashboard-read` reply (B4a; get_field_manager_dashboard in migration
// 20261203120000), parsed slice by slice (Q2, user 2026-12-03): one aggregate
// feeds every tile, and a slice that is missing or malformed fails only its
// own tile. Money arrives as numeric(15,2) text and is read as a number for
// display only; nothing here is written back.
import { z } from "zod";
import { TENANT_ROLES } from "@/shared/tokens";

export const DASHBOARD_BUCKETS = ["today", "7d", "30d"] as const;
export type Bucket = (typeof DASHBOARD_BUCKETS)[number];

/** B4a's roles; B8a (user 2026-12-11) moved the direct-sales manager's scope from DSA to DSM. The RPC refuses the DSA. */
export const OPERATIONAL_DASHBOARD_ROLES = ["ZSM", "TM", "ASM", "DSM"] as const;
export const READ_ONLY_DASHBOARD_ROLES = ["CLIENT_SERVICE_MANAGER", "TENANT_ADMIN"] as const;

const money = z.union([z.string(), z.number()]).transform((v, ctx) => {
  const n = typeof v === "number" ? v : Number(v);
  if (!Number.isFinite(n)) {
    ctx.addIssue({ code: "custom", message: "not an amount" });
    return z.NEVER;
  }
  return n;
});
const n = z.number().int().nonnegative();

const sales = z.object({
  total: money,
  orders: n,
  previous_total: money,
  previous_orders: n,
  delta_pct: z.number().nullable().optional(),
  series: z.array(z.object({ starts_at: z.string(), total: money, previous_total: money })),
});
const pipeline = z.object({ pending: n, paid: n, in_transit: n, delivered: n, cancelled: n, refunded: n });
const awaitingDispatch = z.object({ count: n, overdue: n });
const lowStock = z.object({
  count: n,
  items: z.array(
    z.object({ warehouse: z.string(), sku_code: z.string(), product_name: z.string(), available: money, carton_units: z.number().nullable().optional() }),
  ),
});
const waitingOnYou = z.object({
  total: n,
  items: z.array(z.object({ kind: z.string(), count: n })),
});
const tickets = z.object({ open: n, in_progress: n });
const team = z.object({
  active_by_role: z.record(z.string(), n),
  invited: n,
  field_reps: z.object({ total: n, booking: n }),
  reps: z.array(z.object({ profile_id: z.string(), full_name: z.string().nullable().optional(), role: z.string(), orders: n, booked: money })),
});

const meta = z.object({
  generated_at: z.string(),
  bucket: z.enum(DASHBOARD_BUCKETS),
  role: z.enum(TENANT_ROLES),
  read_only: z.boolean(),
  scope: z.object({ kind: z.string(), labels: z.array(z.string()).optional() }),
});

export type Sales = z.infer<typeof sales>;
export type Pipeline = z.infer<typeof pipeline>;
export type AwaitingDispatch = z.infer<typeof awaitingDispatch>;
export type LowStock = z.infer<typeof lowStock>;
export type WaitingOnYou = z.infer<typeof waitingOnYou>;
export type Tickets = z.infer<typeof tickets>;
export type Team = z.infer<typeof team>;

/** A tile's slice: its value, or null when the reply lacks it or it does not parse. */
export type DashboardView = {
  generatedAt: string;
  bucket: Bucket;
  role: (typeof TENANT_ROLES)[number];
  readOnly: boolean;
  scope: { kind: string; labels: string[] };
  cache: "hit" | "miss" | null;
  sales: Sales | null;
  pipeline: Pipeline | null;
  awaitingDispatch: AwaitingDispatch | null;
  lowStock: LowStock | null;
  /** Absent by design for the read-only roles. */
  waitingOnYou: WaitingOnYou | null;
  tickets: Tickets | null;
  team: Team | null;
};

const slice = <S extends z.ZodType>(schema: S, value: unknown): z.output<S> | null => {
  const r = schema.safeParse(value);
  return r.success ? r.data : null;
};

/** Null when the reply is not a dashboard at all (then every tile shows the error). */
export function parseDashboard(raw: unknown): DashboardView | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const m = meta.safeParse(r);
  if (!m.success) return null;
  return {
    generatedAt: m.data.generated_at,
    bucket: m.data.bucket,
    role: m.data.role,
    readOnly: m.data.read_only,
    scope: { kind: m.data.scope.kind, labels: m.data.scope.labels ?? [] },
    cache: r.cache === "hit" || r.cache === "miss" ? r.cache : null,
    sales: slice(sales, r.sales),
    pipeline: slice(pipeline, r.pipeline),
    awaitingDispatch: slice(awaitingDispatch, r.awaiting_dispatch),
    lowStock: slice(lowStock, r.low_stock),
    waitingOnYou: slice(waitingOnYou, r.waiting_on_you),
    tickets: slice(tickets, r.tickets),
    team: slice(team, r.team),
  };
}

/** Whole-number percentage change; null when there is no previous figure to compare. */
export function deltaPct(current: number, previous: number): number | null {
  if (previous <= 0) return null;
  return Math.round(((current - previous) / previous) * 100);
}
