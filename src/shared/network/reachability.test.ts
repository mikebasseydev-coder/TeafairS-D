import { __resetReachForTest, onServerBack, reportReach } from "./reachability";

beforeEach(() => __resetReachForTest());

describe("reachability (Redmi, 2026-12-10)", () => {
  it("tells the listeners once, on the first answer after a network failure", () => {
    const back = jest.fn();
    onServerBack(back);
    reportReach(true);
    expect(back).not.toHaveBeenCalled();
    reportReach(false);
    reportReach(false);
    reportReach(true);
    reportReach(true);
    expect(back).toHaveBeenCalledTimes(1);
  });

  it("stops telling a listener that unsubscribed", () => {
    const back = jest.fn();
    const off = onServerBack(back);
    off();
    reportReach(false);
    reportReach(true);
    expect(back).not.toHaveBeenCalled();
  });
});
