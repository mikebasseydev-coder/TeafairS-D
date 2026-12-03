// Naira and count formatting without Intl (Hermes ships a partial Intl).

function group(n: number): string {
  return Math.round(Math.abs(n))
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

/** ₦1,284,600 */
export function naira(n: number): string {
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

/** "+12% vs the previous 7 days": the delta in words, never colour alone. */
export function deltaWords(pct: number, previous: string): string {
  if (pct === 0) return `Level with ${previous}`;
  return `${pct > 0 ? "+" : "−"}${Math.abs(pct)}% vs ${previous}`;
}

/** "Updated just now", "Updated 40 s ago", "Updated 3 min ago", "Updated 2 h ago". */
export function updatedAgo(generatedAt: string, now: number): string {
  const t = Date.parse(generatedAt);
  if (!Number.isFinite(t)) return "Updated time unknown";
  const s = Math.max(0, Math.floor((now - t) / 1000));
  if (s < 5) return "Updated just now";
  if (s < 60) return `Updated ${s} s ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return `Updated ${m} min ago`;
  return `Updated ${Math.floor(m / 60)} h ago`;
}
