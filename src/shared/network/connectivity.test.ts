import { isOfflineState } from "./connectivity";

// hoisted above the import by babel-jest
jest.mock("expo-network", () => ({
  NetworkStateType: { NONE: "NONE", WIFI: "WIFI", CELLULAR: "CELLULAR", UNKNOWN: "UNKNOWN" },
  useNetworkState: () => ({}),
}));


describe("isOfflineState", () => {
  it("offline when the device says so in any way", () => {
    expect(isOfflineState({ isConnected: false })).toBe(true);
    expect(isOfflineState({ isConnected: true, isInternetReachable: false })).toBe(true);
    expect(isOfflineState({ type: "NONE" as never })).toBe(true);
  });
  it("online when connected, and while the state is not known yet", () => {
    expect(isOfflineState({ isConnected: true, isInternetReachable: true, type: "WIFI" as never })).toBe(false);
    expect(isOfflineState({})).toBe(false);
    expect(isOfflineState({ isConnected: true, isInternetReachable: undefined })).toBe(false);
  });
});
