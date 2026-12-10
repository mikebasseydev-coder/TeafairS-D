import { isOfflineState, OFFLINE_RECHECK_MS, watchDeviceConnectivity } from "./connectivity";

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

describe("watchDeviceConnectivity (Redmi, 2026-12-10: the way back out of Airplane Mode)", () => {
  type S = Parameters<Parameters<typeof watchDeviceConnectivity>[0]>[0];
  const OFF: S = { isConnected: false, isInternetReachable: false, type: "NONE" as never };
  const ON: S = { isConnected: true, isInternetReachable: true, type: "WIFI" as never };

  function fakeDevice(initial: S) {
    let now = initial;
    let emit: (s: S) => void = () => undefined;
    let foreground: () => void = () => undefined;
    let reads = 0;
    const io = {
      read: async () => {
        reads++;
        return now;
      },
      listen: (cb: (s: S) => void) => ((emit = cb), { remove: () => undefined }),
      onForeground: (cb: () => void) => ((foreground = cb), { remove: () => undefined }),
    };
    return {
      io,
      set: (s: S) => (now = s),
      emit: (s: S) => emit(s),
      foreground: () => foreground(),
      reads: () => reads,
    };
  }

  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it("a reconnect the native listener never reported is found by the offline recheck", async () => {
    const d = fakeDevice(OFF);
    const seen: boolean[] = [];
    const stop = watchDeviceConnectivity((s) => seen.push(isOfflineState(s)), d.io);
    await jest.advanceTimersByTimeAsync(0);
    expect(seen).toEqual([true]);
    d.set(ON); // Airplane Mode off, and no event
    await jest.advanceTimersByTimeAsync(OFFLINE_RECHECK_MS);
    expect(seen).toEqual([true, false]);
    // online: the polling stops
    const reads = d.reads();
    await jest.advanceTimersByTimeAsync(OFFLINE_RECHECK_MS * 3);
    expect(d.reads()).toBe(reads);
    stop();
  });

  it("the recheck never reports offline: going offline is the events' to say", async () => {
    const d = fakeDevice(ON);
    const seen: boolean[] = [];
    const stop = watchDeviceConnectivity((s) => seen.push(isOfflineState(s)), d.io);
    await jest.advanceTimersByTimeAsync(0);
    d.set(OFF);
    d.emit(OFF);
    await jest.advanceTimersByTimeAsync(OFFLINE_RECHECK_MS * 2);
    expect(seen).toEqual([false, true]);
    stop();
  });

  it("a return to the foreground reads the state again", async () => {
    const d = fakeDevice(OFF);
    const seen: boolean[] = [];
    const stop = watchDeviceConnectivity((s) => seen.push(isOfflineState(s)), d.io);
    await jest.advanceTimersByTimeAsync(0);
    d.set(ON);
    d.foreground();
    await jest.advanceTimersByTimeAsync(0);
    expect(seen).toEqual([true, false]);
    stop();
  });

  it("a read that started before an event does not overwrite it", async () => {
    const d = fakeDevice(OFF);
    const seen: boolean[] = [];
    const stop = watchDeviceConnectivity((s) => seen.push(isOfflineState(s)), d.io);
    d.emit(ON); // the event lands before the first read answers
    await jest.advanceTimersByTimeAsync(0);
    expect(seen).toEqual([false]);
    stop();
  });

  it("nothing is reported after the stop", async () => {
    const d = fakeDevice(OFF);
    const seen: boolean[] = [];
    watchDeviceConnectivity((s) => seen.push(isOfflineState(s)), d.io)();
    await jest.advanceTimersByTimeAsync(OFFLINE_RECHECK_MS * 2);
    expect(seen).toEqual([]);
  });
});
