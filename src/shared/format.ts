// Money, counts, dates and "how fresh is this" words for every screen,
// without Intl (Hermes ships a partial Intl). One copy for the app (2026-12-04
// audit): the dashboard, field, restock and Monvelo features each kept their
// own until then. Pure functions only: no state, no feature knowledge.

function group(n: number): string {
  return Math.round(Math.abs(n))
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

/** "₦1,284,600" from a number or the database's money string ("1284600.00"). */
export function naira(v: string | number): string {
  const n = typeof v === "number" ? v : Number(v);
  if (!Number.isFinite(n)) return "₦—";
  return `${n < 0 ? "-" : ""}₦${group(n)}`;
}

/** ₦1.28M, ₦912k: chart axes and tight tiles only, never a ledger figure. */
export function nairaCompact(n: number): string {
  const a = Math.abs(n);
  if (a >= 1_000_000) return `₦${(n / 1_000_000).toFixed(a >= 10_000_000 ? 1 : 2)}M`;
  if (a >= 1_000) return `₦${Math.round(n / 1_000)}k`;
  return naira(n);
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

/** "+12% vs the previous 7 days": the delta in words, never colour alone. */
export function deltaWords(pct: number, previous: string): string {
  if (pct === 0) return `Level with ${previous}`;
  return `${pct > 0 ? "+" : "−"}${Math.abs(pct)}% vs ${previous}`;
}

/** Basis points as a percentage: 8333 -> "83%", 25 -> "0.3%". */
export function percentFromBps(bps: number): string {
  const p = bps / 100;
  return p >= 10 || p === 0 ? `${Math.round(p)}%` : `${p.toFixed(1)}%`;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** "Wed 3 Dec" from an ISO date (yyyy-mm-dd), read as a calendar day. */
export function dayLabel(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return iso;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return `${DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}

/** "3 Dec" from "2026-12-03" or a timestamp's date part (a calendar date from the database). */
export function day(iso: string): string {
  const [, m, d] = iso.slice(0, 10).split("-").map(Number);
  return m >= 1 && m <= 12 && d ? `${d} ${MONTHS[m - 1]}` : iso.slice(0, 10);
}

/** "14:05" in Lagos (UTC+1, no daylight saving) from an ISO timestamp. */
export function lagosTime(iso: string): string {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return "";
  const d = new Date(t + 60 * 60 * 1000);
  return `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
}

function ago(prefix: string, from: number, now: number): string {
  const s = Math.max(0, Math.floor((now - from) / 1000));
  if (s < 5) return `${prefix} just now`;
  if (s < 60) return `${prefix} ${s} s ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${prefix} ${m} min ago`;
  return `${prefix} ${Math.floor(m / 60)} h ago`;
}

/** A live read: "Read just now", "Read 40 s ago", "Read 3 min ago". */
export function readAgo(receivedAt: number, now: number): string {
  return ago("Read", receivedAt, now);
}

/** A cached read, from the entry's own generated_at: "Updated 40 s ago", "Updated 2 h ago". */
export function updatedAgo(generatedAt: string | number, now: number): string {
  const t = typeof generatedAt === "number" ? generatedAt : Date.parse(generatedAt);
  if (!Number.isFinite(t)) return "Updated time unknown";
  return ago("Updated", t, now);
}
