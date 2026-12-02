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
