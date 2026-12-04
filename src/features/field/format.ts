// Money, counts and the read line for the field screens, without Intl (Hermes
// ships a partial Intl). Features share no internals (Spec B §5.1), so the
// field feature keeps its own copy of these few lines.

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

/** "Read just now", "Read 40 s ago", "Read 3 min ago": a live read, so "read", not "updated". */
export function readAgo(receivedAt: number, now: number): string {
  const s = Math.max(0, Math.floor((now - receivedAt) / 1000));
  if (s < 5) return "Read just now";
  if (s < 60) return `Read ${s} s ago`;
  return `Read ${Math.floor(s / 60)} min ago`;
}
