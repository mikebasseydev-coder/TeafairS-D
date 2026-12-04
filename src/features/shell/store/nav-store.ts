// useNavStore (Spec B §5.2.3): the last tab used in each shell, per tenant
// (Tier 2, the `u-<userId>.t-<tenantId>` instance). A tenant switch resets it
// and the binding hook rebinds it to the new tenant, so one tenant's place in
// the app never shows in another.
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { createBindableStorage } from "@/shared/storage/bindable-storage";
import { registerReset } from "@/shared/storage/reset-registry";
import type { ShellKind, ShellTab } from "../services/shells";

export const navStorage = createBindableStorage();

type NavState = {
  lastTab: Partial<Record<ShellKind, ShellTab>>;
  /** The namespace the store is bound to (not persisted): a reset clears it, which makes the binding hook rebind. */
  boundTo: string | null;
  setLastTab: (kind: ShellKind, tab: ShellTab) => void;
  markBound: (ns: string | null) => void;
};

export const useNavStore = create<NavState>()(
  persist(
    (set) => ({
      lastTab: {},
      boundTo: null,
      setLastTab: (kind, tab) => set((s) => (s.lastTab[kind] === tab ? s : { lastTab: { ...s.lastTab, [kind]: tab } })),
      markBound: (boundTo) => set({ boundTo }),
    }),
    {
      name: "shell.nav",
      storage: createJSONStorage(() => navStorage.storage),
      partialize: (s) => ({ lastTab: s.lastTab }),
      skipHydration: true,
    },
  ),
);

export const selectLastTab = (kind: ShellKind | null) => (s: NavState) => (kind ? s.lastTab[kind] : undefined);

// Detach first: the tenant's last tab stays in its own namespace.
registerReset("tenant", "shell.nav", () => {
  navStorage.unbind();
  useNavStore.setState({ lastTab: {}, boundTo: null });
});
