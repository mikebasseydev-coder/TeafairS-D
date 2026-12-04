// Money, counts, dates and the read lines for the restock screens, without
// Intl (Hermes ships a partial Intl). Features share no internals (Spec B
// §5.1), so the restock feature keeps its own copy of these few lines.

function group(n: number): string {
  return Math.round(Math.abs(n))
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

/** "₦142,000" from the database's money string ("142000.00"). */
export function naira(v: string | number): string {
  const n = typeof v === "number" ? v : Number(v);
  if (!Number.isFinite(n)) return "₦—";
  return `${n < 0 ? "-" : ""}₦${group(n)}`;
}

export function count(n: number): string {
  return group(n);
}

/** "1,200", "2.5": a quantity string as the database gives it, grouped. */
export function qty(v: string): string {
  const [whole, frac] = v.split(".");
  const n = Number(whole);
  return Number.isFinite(n) && whole !== "" ? group(n) + (frac ? `.${frac}` : "") : v;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "3 Dec" from "2026-12-03" (a Lagos calendar date from the database). */
export function day(iso: string): string {
  const [, m, d] = iso.slice(0, 10).split("-").map(Number);
  return m >= 1 && m <= 12 && d ? `${d} ${MONTHS[m - 1]}` : iso.slice(0, 10);
}

function ago(prefix: string, from: number, now: number): string {
  const s = Math.max(0, Math.floor((now - from) / 1000));
  if (s < 5) return `${prefix} just now`;
  if (s < 60) return `${prefix} ${s} s ago`;
  return `${prefix} ${Math.floor(s / 60)} min ago`;
}

/** A live read: "Read 40 s ago". */
export const readAgo = (at: number, now: number) => ago("Read", at, now);
/** A cached read: "Updated 40 s ago", from the entry's own generated_at. */
export const updatedAgo = (at: number, now: number) => ago("Updated", at, now);
