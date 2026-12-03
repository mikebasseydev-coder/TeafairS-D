import { count, dayLabel, naira, percentFromBps, readAgo } from "./format";

describe("monvelo format", () => {
  it("naira from database strings", () => {
    expect(naira("1284600.00")).toBe("₦1,284,600");
    expect(naira("0.00")).toBe("₦0");
    expect(naira("oops")).toBe("₦—");
    expect(count(12345)).toBe("12,345");
  });
  it("shares from basis points", () => {
    expect(percentFromBps(8333)).toBe("83%");
    expect(percentFromBps(25)).toBe("0.3%");
    expect(percentFromBps(0)).toBe("0%");
  });
  it("calendar days and read times", () => {
    expect(dayLabel("2026-12-03")).toBe("Thu 3 Dec");
    expect(readAgo(0, 2_000)).toBe("Read just now");
    expect(readAgo(0, 40_000)).toBe("Read 40 s ago");
    expect(readAgo(0, 200_000)).toBe("Read 3 min ago");
  });
});
