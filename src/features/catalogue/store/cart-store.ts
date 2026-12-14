// useCartStore (Spec B §5; B7): the field rep's order in the making, and the
// last catalogue they read, persisted in the active tenant's encrypted MMKV
// instance so an order can be built in a market with no signal, even after a
// restart, and never shows under another tenant. Kept: the lines (packs and
// cartons per product), the shop, how the shop pays, each card's unit, and the
// last good catalogue and shop list with the time they were read (product
// names, trade prices, stock counts; shop names and addresses only, never a
// phone or an owner). The server prices and checks every order when it sends,
// so a saved price is only a guide. A tenant switch detaches the namespace.
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { createBindableStorage } from "@/shared/storage/bindable-storage";
import { registerReset } from "@/shared/storage/reset-registry";
import type { Catalogue, OrderShop, Product } from "../services/catalogue-reply";
import { removeLine, step, type Cart, type PackUnit } from "../services/cart";
import type { Settlement } from "../services/catalogue-service";

export const cartStorage = createBindableStorage();

export type Saved<T> = { value: T; savedAt: number; key: string };

type CartState = {
  cart: Cart;
  shop: OrderShop | null;
  settlement: Settlement;
  /** The unit each product card shows (Pack or Carton). */
  units: Record<string, PackUnit>;
  catalogue: Saved<Catalogue> | null;
  shops: Saved<OrderShop[]> | null;
  boundTo: string | null;
  stepLine: (p: Product, unit: PackUnit, delta: 1 | -1) => void;
  remove: (sku: string) => void;
  setUnit: (sku: string, unit: PackUnit) => void;
  setShop: (shop: OrderShop | null) => void;
  setSettlement: (s: Settlement) => void;
  saveCatalogue: (key: string, value: Catalogue, at: number) => void;
  saveShops: (key: string, value: OrderShop[], at: number) => void;
  /** After a submit: the lines and the payment go, the shop stays for the next order. */
  clearOrder: () => void;
  markBound: (ns: string | null) => void;
};

const EMPTY = {
  cart: {} as Cart,
  shop: null,
  // B8d: customers pay Teafair directly (bank transfer or Monvelo); the catalogue narrows it further
  settlement: "BANK_TRANSFER" as Settlement,
  units: {} as Record<string, PackUnit>,
  catalogue: null,
  shops: null,
};

export const useCartStore = create<CartState>()(
  persist(
    (set) => ({
      ...EMPTY,
      boundTo: null,
      stepLine: (p, unit, delta) =>
        set((s) => {
          const cart = step(s.cart, p, unit, delta);
          return cart === s.cart ? s : { cart };
        }),
      remove: (sku) => set((s) => ({ cart: removeLine(s.cart, sku) })),
      setUnit: (sku, unit) => set((s) => (s.units[sku] === unit ? s : { units: { ...s.units, [sku]: unit } })),
      // another shop keeps the lines, but a Monvelo choice made for one shop never carries to the next
      setShop: (shop) => set((s) => ({ shop, settlement: s.shop?.id === shop?.id ? s.settlement : "BANK_TRANSFER" })),
      setSettlement: (settlement) => set({ settlement }),
      saveCatalogue: (key, value, at) => set({ catalogue: { key, value, savedAt: at } }),
      saveShops: (key, value, at) => set({ shops: { key, value, savedAt: at } }),
      clearOrder: () => set({ cart: {}, settlement: "BANK_TRANSFER" }),
      markBound: (boundTo) => set({ boundTo }),
    }),
    {
      name: "catalogue.cart",
      storage: createJSONStorage(() => cartStorage.storage),
      partialize: (s) => ({
        cart: s.cart,
        shop: s.shop,
        settlement: s.settlement,
        units: s.units,
        catalogue: s.catalogue,
        shops: s.shops,
      }),
      skipHydration: true,
    },
  ),
);

// Detach first: the tenant's cart stays in its own namespace.
registerReset("tenant", "catalogue.cart", () => {
  cartStorage.unbind();
  useCartStore.setState({ ...EMPTY, boundTo: null });
});
