// The catalogue and the shop list for the catalogue and cart screens (B7):
// read live while online, and each good read saved in the tenant's cart store,
// so with no signal the last copy is shown with its time instead of nothing.
// A ZSA's catalogue is read through the chosen shop (its territory's stock);
// an ASA's, a TM's and a shop owner's through their own territory.
import { useCallback, useEffect } from "react";
import { useActiveRole, useClaims } from "@/features/auth";
import type { AppError } from "@/shared/network/errors";
import { useLiveRead } from "@/shared/network/live-read";
import { ORDERING_ROLES, type Catalogue, type OrderShop } from "../services/catalogue-reply";
import { readCatalogue, readOrderShops } from "../services/catalogue-service";
import { useCartStore } from "../store/cart-store";
import { useCartBinding } from "./use-cart-binding";

const CATALOGUE_POLL_MS = 60_000;
const SHOPS_POLL_MS = 5 * 60_000;

export type CatalogueData = {
  catalogue: Catalogue | null;
  source: "live" | "saved" | null;
  savedAt: number | null;
  loading: boolean;
  offline: boolean;
  error: AppError | null;
  refresh: () => void;
  /** Field reps only. */
  orders: boolean;
  namesTerritory: boolean;
  shops: OrderShop[] | null;
  shopsLoading: boolean;
};

export function useCatalogue(): CatalogueData {
  const bound = useCartBinding();
  const role = useActiveRole();
  const { activeTenantId } = useClaims();
  const orders = role != null && (ORDERING_ROLES as readonly string[]).includes(role);
  const shop = useCartStore((s) => s.shop);
  const shopParam = role === "ZSA" ? (shop?.id ?? null) : null;
  const key = activeTenantId ? `catalogue:${activeTenantId}:${shopParam ?? "-"}` : null;
  const load = useCallback(() => readCatalogue(shopParam), [shopParam]);
  const live = useLiveRead(key, load, CATALOGUE_POLL_MS);

  const shopsKey = activeTenantId && orders ? `order-shops:${activeTenantId}` : null;
  const shopsLive = useLiveRead(shopsKey, readOrderShops, SHOPS_POLL_MS);

  const saved = useCartStore((s) => s.catalogue);
  const savedShops = useCartStore((s) => s.shops);
  const saveCatalogue = useCartStore((s) => s.saveCatalogue);
  const saveShops = useCartStore((s) => s.saveShops);

  useEffect(() => {
    if (bound && key && live.view && live.receivedAt) saveCatalogue(key, live.view, live.receivedAt);
  }, [bound, key, live.view, live.receivedAt, saveCatalogue]);
  useEffect(() => {
    if (bound && shopsKey && shopsLive.view && shopsLive.receivedAt) saveShops(shopsKey, shopsLive.view, shopsLive.receivedAt);
  }, [bound, shopsKey, shopsLive.view, shopsLive.receivedAt, saveShops]);

  const useSaved = !live.view && saved != null && saved.key === key;
  return {
    catalogue: live.view ?? (useSaved ? saved.value : null),
    source: live.view ? "live" : useSaved ? "saved" : null,
    savedAt: useSaved ? saved.savedAt : null,
    loading: live.loading,
    offline: live.offline,
    error: live.error,
    refresh: live.refresh,
    orders,
    namesTerritory: role === "ZSA",
    shops: shopsLive.view ?? (savedShops && savedShops.key === shopsKey ? savedShops.value : null),
    shopsLoading: shopsLive.loading,
  };
}
