// Money and counts for the Monvelo screens, without Intl (Hermes ships a
// partial Intl). The monvelo feature shares nothing with dashboard (A6 §15,
// Spec B §5.1), so it keeps its own copy of these few lines.

function group(n: number): string {
  return Math.round(Math.abs(n))
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

/** "₦1,284,600" from the database's money string ("1284600.00"). */
export function naira(v: string | number): string {
  const n = typeof v === "number" ? v : Number(v);
  if (!Number.isFinite(n)) return "₦—";
  return `${n < 0 ? "-" : ""}₦${group(n)}`;
}

export function count(n: number): string {
  return group(n);
}

/** Basis points as a percentage: 8333 -> "83%", 25 -> "0.3%". */
export function percentFromBps(bps: number): string {
  const p = bps / 100;
  return p >= 10 || p === 0 ? `${Math.round(p)}%` : `${p.toFixed(1)}%`;
}

/** "Wed 3 Dec" from an ISO date (yyyy-mm-dd), read as a calendar day. */
export function dayLabel(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return iso;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${days[d.getUTCDay()]} ${d.getUTCDate()} ${months[d.getUTCMonth()]}`;
}

/** "Read just now", "Read 40 s ago", "Read 3 min ago": live reads, so "read", not "updated". */
export function readAgo(receivedAt: number, now: number): string {
  const s = Math.max(0, Math.floor((now - receivedAt) / 1000));
  if (s < 5) return "Read just now";
  if (s < 60) return `Read ${s} s ago`;
  return `Read ${Math.floor(s / 60)} min ago`;
}
