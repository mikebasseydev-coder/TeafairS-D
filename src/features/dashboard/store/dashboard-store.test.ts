import { runResets } from "@/shared/storage/reset-registry";
import { fromGateway, networkError } from "@/shared/network/errors";
import { parseDashboard } from "../services/dashboard-reply";
import { selectEntry, useDashboardStore } from "./dashboard-store";

const view = parseDashboard({
  generated_at: "2026-12-03T09:00:00Z",
  bucket: "today",
  role: "TM",
  read_only: false,
  scope: { kind: "territory", labels: [] },
})!;

describe("useDashboardStore", () => {
  beforeEach(() => useDashboardStore.setState({ entries: {} }));

  it("an entry counts only for the tenant it was read for", () => {
    useDashboardStore.getState().succeed("t1", "today", view, 1);
    const s = useDashboardStore.getState();
    expect(selectEntry("t1", "today")(s)?.view).toBe(view);
    expect(selectEntry("t2", "today")(s)).toBeUndefined();
    expect(selectEntry(null, "today")(s)).toBeUndefined();
  });

  it("a refused refresh keeps the last figures with the error", () => {
    const st = useDashboardStore.getState();
    st.succeed("t1", "today", view, 1);
    st.start("t1", "today");
    st.fail("t1", "today", fromGateway(503, { error: { code: "RETRY", message: "busy" } }));
    const e = selectEntry("t1", "today")(useDashboardStore.getState())!;
    expect(e.view).toBe(view);
    expect(e.error?.code).toBe("RETRY");
    expect(e.loading).toBe(false);
  });

  it("a network failure drops the figures: nothing stale offline", () => {
    const st = useDashboardStore.getState();
    st.succeed("t1", "today", view, 1);
    st.fail("t1", "today", networkError());
    const e = selectEntry("t1", "today")(useDashboardStore.getState())!;
    expect(e.view).toBeNull();
    expect(e.error?.code).toBe("NETWORK");
  });

  it("clear drops every period", () => {
    const st = useDashboardStore.getState();
    st.succeed("t1", "today", view, 1);
    st.succeed("t1", "7d", view, 1);
    st.clear();
    expect(useDashboardStore.getState().entries).toEqual({});
  });

  it("starting for another tenant drops the first tenant's figures", () => {
    const st = useDashboardStore.getState();
    st.succeed("t1", "today", view, 1);
    st.start("t2", "today");
    const e = selectEntry("t2", "today")(useDashboardStore.getState())!;
    expect(e.view).toBeNull();
  });

  it("the tenant reset clears everything", async () => {
    useDashboardStore.getState().succeed("t1", "7d", view, 1);
    await runResets("tenant");
    expect(useDashboardStore.getState().entries).toEqual({});
  });
});
