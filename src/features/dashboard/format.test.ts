import { count, deltaWords, naira, nairaCompact } from "./format";

describe("dashboard format", () => {
  it("groups naira", () => {
    expect(naira(1284600)).toBe("₦1,284,600");
    expect(naira(0)).toBe("₦0");
    expect(naira(-48000)).toBe("-₦48,000");
  });
  it("compacts naira", () => {
    expect(nairaCompact(1284600)).toBe("₦1.28M");
    expect(nairaCompact(36480900)).toBe("₦36.5M");
    expect(nairaCompact(912300)).toBe("₦912k");
    expect(nairaCompact(640)).toBe("₦640");
  });
  it("groups counts", () => {
    expect(count(1018)).toBe("1,018");
  });
  it("says the delta in words", () => {
    expect(deltaWords(12, "the previous 7 days")).toBe("+12% vs the previous 7 days");
    expect(deltaWords(-4, "yesterday")).toBe("−4% vs yesterday");
    expect(deltaWords(0, "yesterday")).toBe("Level with yesterday");
  });
});
