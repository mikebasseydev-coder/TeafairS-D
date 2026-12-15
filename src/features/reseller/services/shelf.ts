// Which shelf Book Order shows (B9, Redmi 1.7): this read while it is good,
// else the copy saved on this phone for the same tenant, so an order can be
// built and queued with no signal.
import type { PremiseCatalogue } from "./reseller-reply";

export type SavedShelf = { key: string; value: PremiseCatalogue; savedAt: number };

export type Shelf = { catalogue: PremiseCatalogue | null; source: "live" | "saved" | null; savedAt: number | null };

export function pickShelf(live: PremiseCatalogue | null, saved: SavedShelf | null, key: string | null): Shelf {
  if (live) return { catalogue: live, source: "live", savedAt: null };
  if (saved && key && saved.key === key) return { catalogue: saved.value, source: "saved", savedAt: saved.savedAt };
  return { catalogue: null, source: null, savedAt: null };
}
