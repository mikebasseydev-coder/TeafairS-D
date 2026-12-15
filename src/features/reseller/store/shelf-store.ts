// useShelfStore (B9, Redmi 1.7, 2026-12-15): the last premise shelf the
// retailer read, persisted in the active tenant's encrypted MMKV instance, so
// an order can be booked in Airplane Mode (and after a restart) and waits in
// the offline queue, as the B7 field catalogue does. Kept: the products and
// wholesale prices, the depot's and warehouse's counts, and the paired shops'
// names and addresses (never a phone or an owner), with the time they were
// read. The server prices and checks the order when it sends, so a saved
// price or count is only a guide. A tenant switch detaches the namespace.
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { createBindableStorage } from "@/shared/storage/bindable-storage";
import { registerReset } from "@/shared/storage/reset-registry";
import type { SavedShelf } from "../services/shelf";
import type { PremiseCatalogue } from "../services/reseller-reply";

export const shelfStorage = createBindableStorage();

type ShelfState = {
  shelf: SavedShelf | null;
  boundTo: string | null;
  save: (key: string, value: PremiseCatalogue, at: number) => void;
  markBound: (ns: string | null) => void;
};

export const useShelfStore = create<ShelfState>()(
  persist(
    (set) => ({
      shelf: null,
      boundTo: null,
      save: (key, value, at) => set({ shelf: { key, value, savedAt: at } }),
      markBound: (boundTo) => set({ boundTo }),
    }),
    {
      name: "reseller.shelf",
      storage: createJSONStorage(() => shelfStorage.storage),
      partialize: (s) => ({ shelf: s.shelf }),
      skipHydration: true,
    },
  ),
);

// Detach first: the tenant's shelf stays in its own namespace.
registerReset("tenant", "reseller.shelf", () => {
  shelfStorage.unbind();
  useShelfStore.setState({ shelf: null, boundTo: null });
});
