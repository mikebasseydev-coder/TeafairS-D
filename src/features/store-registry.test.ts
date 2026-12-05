// Spec B §5: importing every barrel registers every store with state.
import { registeredResets } from "@/shared/storage/reset-registry";
import "@/features/auth";
import "@/features/tenant";
import "@/features/shell";
import "@/features/dashboard";
import "@/features/chat";
import "@/features/queue";
import "@/shared/network/queue/queue-store";

describe("the reset registry knows every store with state (B2 to B5)", () => {
  it("session scope", () => {
    expect(registeredResets("session")).toEqual(
      expect.arrayContaining(["auth.session", "tier3.auth.otp", "tenant.tenant", "tenant.invitations", "tier3.tenant.pin-entry", "shell.prefs"]),
    );
  });
  it("tenant scope", () => {
    expect(registeredResets("tenant")).toEqual(expect.arrayContaining(["tenant.pin-status", "tier3.tenant.pin-entry", "tier3.auth.otp", "shell.nav", "network.queue-status", "dashboard.home", "network.queue", "chat.composer", "queue.attention"]));
  });
});
