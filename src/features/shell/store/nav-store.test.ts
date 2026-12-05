import { runResets } from "@/shared/storage/reset-registry";
import { navStorage, useNavStore } from "./nav-store";

const kv = () => {
  const m = new Map<string, string>();
  return { m, getString: (k: string) => m.get(k), set: (k: string, v: string) => void m.set(k, v), remove: (k: string) => m.delete(k) };
};

async function bindTo(store: ReturnType<typeof kv>, ns: string) {
  navStorage.bind(store, ns);
  await useNavStore.persist.rehydrate();
  useNavStore.getState().markBound(ns);
}

describe("useNavStore per tenant (Spec B §5.2.3)", () => {
  afterEach(() => runResets("tenant"));

  it("each tenant keeps its own last tab; a switch shows none of the other's", async () => {
    const teafair = kv();
    const sureach = kv();

    await bindTo(teafair, "u-ada.t-teafair");
    useNavStore.getState().setLastTab("field-manager", "approvals");
    expect(JSON.parse(teafair.m.get("shell.nav")!).state.lastTab).toEqual({ "field-manager": "approvals" });

    // the switch: the tenant reset detaches and clears, then the hook rebinds
    await runResets("tenant");
    expect(useNavStore.getState().lastTab).toEqual({});
    expect(useNavStore.getState().boundTo).toBeNull();
    expect(navStorage.boundTo()).toBeNull();
    // clearing memory never reached the first tenant's namespace
    expect(JSON.parse(teafair.m.get("shell.nav")!).state.lastTab).toEqual({ "field-manager": "approvals" });

    await bindTo(sureach, "u-ada.t-sureach");
    expect(useNavStore.getState().lastTab).toEqual({});
    useNavStore.getState().setLastTab("pos", "lookup");

    await runResets("tenant");
    await bindTo(teafair, "u-ada.t-teafair");
    expect(useNavStore.getState().lastTab).toEqual({ "field-manager": "approvals" });
  });

  it("the binding state is not persisted", async () => {
    const store = kv();
    await bindTo(store, "u-ada.t-teafair");
    useNavStore.getState().setLastTab("shop", "pickups");
    expect(JSON.parse(store.m.get("shell.nav")!).state).toEqual({ lastTab: { shop: "pickups" } });
  });
});
