import { fromPostgrest, networkError } from "@/shared/network/errors";
import { isMonveloOff, tileState } from "./live-read";

jest.mock("expo-network", () => ({ NetworkStateType: { NONE: "NONE" }, useNetworkState: () => ({}) }));

const base = { view: { a: 1 }, error: null, loading: false, offline: false };

describe("tileState", () => {
  it("offline wins over any figure", () => {
    expect(tileState({ ...base, offline: true }, 5)).toEqual({ status: "error", message: "Unavailable offline" });
  });
  it("ready, refreshing, missing and refused", () => {
    expect(tileState(base, 5)).toEqual({ status: "ready" });
    expect(tileState({ ...base, loading: true }, 5)).toEqual({ status: "loading", hasData: true });
    expect(tileState(base, null)).toEqual({ status: "error", message: "This figure is missing from the reply." });
    expect(tileState({ ...base, view: null, error: fromPostgrest({ code: "42501", message: "nope" }, 403) }, null)).toEqual({ status: "error", message: "nope" });
  });
});

describe("isMonveloOff", () => {
  it("reads the database's switch, not any refusal", () => {
    expect(isMonveloOff(fromPostgrest({ code: "42501", message: "Monvelo is not enabled for this tenant" }, 403))).toBe(true);
    expect(isMonveloOff(fromPostgrest({ code: "42501", message: "role TM may not perform this operation" }, 403))).toBe(false);
    expect(isMonveloOff(networkError())).toBe(false);
  });
});
