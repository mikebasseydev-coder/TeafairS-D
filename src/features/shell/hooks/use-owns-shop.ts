// B4d (ruling 2026-12-04): a POS agent gets the Restock tab only while they
// own a registered shop. Read through RLS (retail_shops: an owner sees their
// own rows) as a count only, no shop row. The answer is kept per person for
// the session, so the tab bar does not flicker on each render; a failed read
// (offline) counts as no shop, and the next mount asks again.
import { useEffect, useState } from "react";
import { useUserId } from "@/features/auth";
import { supabase } from "@/shared/network/supabase";

const known = new Map<string, boolean>();

/** true or false; null when the read failed (offline), which is not remembered. */
async function ownsShop(userId: string): Promise<boolean | null> {
  const { count, error } = await supabase()
    .from("retail_shops")
    .select("id", { count: "exact", head: true })
    .eq("owner_id", userId);
  return error ? null : (count ?? 0) > 0;
}

/** null while unknown; always false when not asked (another role). */
export function useOwnsShop(ask: boolean): boolean | null {
  const userId = useUserId();
  const cached = userId ? known.get(userId) : undefined;
  const [answer, setAnswer] = useState<boolean | null>(cached ?? null);
  useEffect(() => {
    // a remembered answer is read below, during render
    if (!ask || !userId || known.has(userId)) return;
    let live = true;
    void ownsShop(userId).then((yes) => {
      if (yes !== null) known.set(userId, yes);
      if (live) setAnswer(yes ?? false);
    });
    return () => {
      live = false;
    };
  }, [ask, userId]);
  if (!ask) return false;
  return userId ? (known.get(userId) ?? answer) : null;
}

/** Tests and sign-out start afresh. */
export function forgetShopOwnership(): void {
  known.clear();
}
