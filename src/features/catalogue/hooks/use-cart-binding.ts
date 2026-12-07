// Binds the cart store to the active tenant's MMKV instance while the
// catalogue or the cart is open; rebinds on a tenant switch and after a
// tenant reset (as the chat composer, B5).
import { useEffect } from "react";
import { useClaims, useUserId } from "@/features/auth";
import { log } from "@/shared/observability/log";
import { namespaceId, openTenantStore } from "@/shared/storage/mmkv";
import { cartStorage, useCartStore } from "../store/cart-store";

export function useCartBinding(): boolean {
  const userId = useUserId();
  const { activeTenantId } = useClaims();
  const boundTo = useCartStore((s) => s.boundTo);
  const ns = userId && activeTenantId ? namespaceId(userId, activeTenantId) : null;

  useEffect(() => {
    if (!userId || !activeTenantId || !ns || boundTo === ns) return;
    let live = true;
    (async () => {
      const store = await openTenantStore(userId, activeTenantId);
      if (!live) return;
      cartStorage.bind(store, ns);
      await useCartStore.persist.rehydrate();
      useCartStore.getState().markBound(ns);
    })().catch(() => log.warn("catalogue.binding_failed"));
    return () => {
      live = false;
    };
  }, [userId, activeTenantId, ns, boundTo]);

  return ns !== null && boundTo === ns;
}
