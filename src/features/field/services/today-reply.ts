// get_field_agent_today (B4c, migration 20261205120000), parsed slice by
// slice: a slice missing or malformed fails its own tile, never its
// neighbours (Spec B §4 Bento rule). Counts and totals only: the reply names
// no shop, owner, phone or buyer, and nothing here would keep one (NDPA).
import { z } from "zod";

export const FIELD_TODAY_ROLES = ["ZSA", "ASA"] as const;

const n = z.number().int().nonnegative();
const money = z.union([z.string(), z.number()]).transform((v) => String(v));

const shape = {
  role: z.enum(FIELD_TODAY_ROLES),
  date: z.string(),
  scope: z.object({ kind: z.enum(["zone", "area"]), label: z.string().nullable() }),
  route: z.discriminatedUnion("assigned", [
    z.object({ assigned: z.literal(false) }),
    z.object({ assigned: z.literal(true), status: z.enum(["PLANNED", "IN_PROGRESS", "COMPLETED"]), stops: n, visited: n }),
  ]),
  orders_today: z.object({ count: n, total: money }),
  shops_covered: z.object({ count: n, in: z.enum(["zone", "territory"]) }),
};

export type TodayView = { [K in keyof typeof shape]: z.infer<(typeof shape)[K]> | null };
export type TodayRoute = NonNullable<TodayView["route"]>;

/** Each key parsed alone; a bad slice is null. */
export function parseToday(raw: unknown): TodayView {
  const o = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const out = {} as Record<string, unknown>;
  for (const k of Object.keys(shape) as (keyof typeof shape)[]) {
    const r = shape[k].safeParse(o[k]);
    out[k] = r.success ? r.data : null;
  }
  return out as TodayView;
}

/** "Your area · Allen", "Your zone · Ekiti"; the place name when the database has one. */
export function scopeWords(scope: TodayView["scope"]): string {
  if (!scope) return "Your beat";
  const head = scope.kind === "zone" ? "Your zone" : "Your area";
  return scope.label ? `${head} · ${scope.label}` : head;
}

export const ROUTE_STATUS_WORDS: Record<"PLANNED" | "IN_PROGRESS" | "COMPLETED", string> = {
  PLANNED: "Planned",
  IN_PROGRESS: "In progress",
  COMPLETED: "Completed",
};
