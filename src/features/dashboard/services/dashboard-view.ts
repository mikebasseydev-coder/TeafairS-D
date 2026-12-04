// Pure helpers between the reply and the tiles: spans that fill every Bento
// row, the pipeline's stages, the trend's running totals and Lagos tick labels.
import type { BentoSpan } from "@/shared/ui";
import type { SemanticTone } from "@/shared/tokens";
import type { Bucket, Pipeline, Sales, WaitingOnYou } from "./dashboard-reply";

export type TileKey = "sales" | "pipeline" | "dispatch" | "waiting" | "lowstock" | "tickets" | "team";

/**
 * The tiles in order with their spans, so every row is full: 10 cells on two
 * columns, 12 on four. The read-only roles have no "Waiting on you" tile.
 */
export function tileLayout(readOnly: boolean, columns: 2 | 4): { key: TileKey; span: BentoSpan }[] {
  const wide = columns === 4;
  if (readOnly) {
    return [
      { key: "sales", span: "2x1" },
      { key: "pipeline", span: "2x1" },
      { key: "dispatch", span: wide ? "2x1" : "1x1" },
      { key: "lowstock", span: wide ? "2x1" : "1x1" },
      { key: "tickets", span: wide ? "2x1" : "1x1" },
      { key: "team", span: wide ? "2x1" : "1x1" },
    ];
  }
  return [
    { key: "sales", span: "2x1" },
    { key: "pipeline", span: "2x1" },
    { key: "dispatch", span: "1x1" },
    { key: "waiting", span: "1x1" },
    { key: "lowstock", span: wide ? "2x1" : "1x1" },
    { key: "tickets", span: wide ? "2x1" : "1x1" },
    { key: "team", span: "2x1" },
  ];
}

export const cells = (span: BentoSpan) => (span === "1x1" ? 1 : span === "2x1" ? 2 : 4);

export type Stage = { key: string; label: string; count: number; tone: SemanticTone };

export function pipelineStages(p: Pipeline): Stage[] {
  return [
    { key: "pending", label: "Pending", count: p.pending, tone: "pending" },
    { key: "paid", label: "Paid", count: p.paid, tone: "warning" },
    { key: "transit", label: "In transit", count: p.in_transit, tone: "info" },
    { key: "delivered", label: "Delivered", count: p.delivered, tone: "success" },
    { key: "cancelled", label: "Cancelled", count: p.cancelled + p.refunded, tone: "neutral" },
  ];
}

export const BUCKET_COPY: Record<Bucket, { label: string; previous: string }> = {
  today: { label: "Today", previous: "yesterday" },
  "7d": { label: "7 days", previous: "the previous 7 days" },
  "30d": { label: "30 days", previous: "the previous 30 days" },
};

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** A slot's label in Lagos time (UTC+1 all year, no daylight saving). */
export function lagosTick(startsAt: string, bucket: Bucket): string {
  const d = new Date(Date.parse(startsAt) + 3_600_000);
  if (bucket === "today") return String(d.getUTCHours()).padStart(2, "0");
  if (bucket === "7d") return DAYS[d.getUTCDay()];
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}

/** Running totals, this period against the last, for the area chart. */
export function trend(sales: Sales, bucket: Bucket): { current: number[]; previous: number[]; ticks: string[] } {
  let c = 0;
  let p = 0;
  const current = [0];
  const previous = [0];
  for (const s of sales.series) {
    c += s.total;
    p += s.previous_total;
    current.push(c);
    previous.push(p);
  }
  return { current, previous, ticks: sales.series.map((s) => lagosTick(s.starts_at, bucket)) };
}

const KIND_WORDS: Record<string, (n: number) => string> = {
  tickets_assigned: (n) => `${n} ticket${n === 1 ? "" : "s"} for you`,
  tickets_unassigned: (n) => `${n} unassigned`,
};

/** "2 tickets for you · 1 unassigned"; kinds with nothing waiting are left out. */
export function waitingWords(w: WaitingOnYou): string {
  const parts = w.items.filter((i) => i.count > 0).map((i) => (KIND_WORDS[i.kind] ?? ((n: number) => `${n} ${i.kind.replace(/_/g, " ")}`))(i.count));
  return parts.length ? parts.join(" · ") : "Nothing waiting";
}

export const activeCount = (byRole: Record<string, number>) => Object.values(byRole).reduce((a, b) => a + b, 0);
