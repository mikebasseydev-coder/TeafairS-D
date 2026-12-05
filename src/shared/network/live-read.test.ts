import { fromPostgrest } from "./errors";
import { tileState } from "./live-read";

jest.mock("expo-network", () => ({ NetworkStateType: { NONE: "NONE" }, useNetworkState: () => ({}) }));

const base = { view: { a: 1 }, error: null, loading: false, offline: false };

describe("tileState", () => {
  it("offline wins over any figure", () => {
    // offline is its own state: the tile shows the amber "Unavailable offline" badge and bar, never a figure
    expect(tileState({ ...base, offline: true }, 5)).toEqual({ status: "offline" });
  });
  it("ready, refreshing, missing and refused", () => {
    expect(tileState(base, 5)).toEqual({ status: "ready" });
    expect(tileState({ ...base, loading: true }, 5)).toEqual({ status: "loading", hasData: true });
    expect(tileState(base, null)).toEqual({ status: "error", message: "This figure is missing from the reply." });
    expect(tileState({ ...base, view: null, error: fromPostgrest({ code: "42501", message: "nope" }, 403) }, null)).toEqual({ status: "error", message: "nope" });
  });
});
