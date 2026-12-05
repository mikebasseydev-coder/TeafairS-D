// Binds the chat store to the active tenant's MMKV instance while a chat
// screen is open; rebinds on a tenant switch and after a tenant reset.
import { useEffect } from "react";
import { useClaims, useUserId } from "@/features/auth";
import { log } from "@/shared/observability/log";
import { namespaceId, openTenantStore } from "@/shared/storage/mmkv";
import { chatStorage, useChatStore } from "../store/chat-store";

export function useChatBinding(): boolean {
  const userId = useUserId();
  const { activeTenantId } = useClaims();
  const boundTo = useChatStore((s) => s.boundTo);
  const ns = userId && activeTenantId ? namespaceId(userId, activeTenantId) : null;

  useEffect(() => {
    if (!userId || !activeTenantId || !ns || boundTo === ns) return;
    let live = true;
    (async () => {
      const store = await openTenantStore(userId, activeTenantId);
      if (!live) return;
      chatStorage.bind(store, ns);
      await useChatStore.persist.rehydrate();
      useChatStore.getState().markBound(ns);
    })().catch(() => log.warn("chat.binding_failed"));
    return () => {
      live = false;
    };
  }, [userId, activeTenantId, ns, boundTo]);

  return ns !== null && boundTo === ns;
}
