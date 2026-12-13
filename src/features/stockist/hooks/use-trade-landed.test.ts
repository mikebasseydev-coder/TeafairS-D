import { queuedByOrder } from "./use-trade-landed";

const ID = "0d000000-0000-4000-8000-000000000001";

describe("the stockist's queued writes", () => {
  it("names the newest write of each order by its order id", () => {
    expect(
      queuedByOrder([
        { group: `trade:${ID}`, status: "DONE" },
        { group: `trade:${ID}`, status: "PENDING" },
        { group: "chat:x", status: "PENDING" },
        { group: undefined, status: "PENDING" },
      ]),
    ).toEqual({ [ID]: "PENDING" });
  });
});
