import { runResets } from "@/shared/storage/reset-registry";
import { useQueueStatusStore } from "@/shared/network/queue/queue-status-store";
import { switchRefusal } from "./switch-policy";

describe("the tenant switch waits for the queue (Spec B §5, §9.4)", () => {
  it("an empty queue allows the switch", () => {
    expect(switchRefusal(0)).toBeNull();
  });
  it("waiting writes refuse it, in words", () => {
    expect(switchRefusal(1)).toBe("1 change is still waiting to send. Switch when they have synced.");
    expect(switchRefusal(3)).toBe("3 changes are still waiting to send. Switch when they have synced.");
  });
  it("the queue's counts belong to the tenant and reset with it", async () => {
    useQueueStatusStore.getState().setCounts({ pending: 2, attention: 1 });
    await runResets("tenant");
    expect(useQueueStatusStore.getState()).toMatchObject({ pending: 0, attention: 0 });
  });
});
