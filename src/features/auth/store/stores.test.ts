import { onAppStateChange } from "@/shared/storage/tier3";
import { runResets } from "@/shared/storage/reset-registry";
import { useOtpStore } from "./otp-store";
import { useSessionStore } from "./session-store";

const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
const token = (meta: object) => `${b64({ alg: "none" })}.${b64({ sub: "u-1", exp: 9e9, app_metadata: meta })}.sig`;

describe("useSessionStore", () => {
  it("decodes the claims as hints and signs out on a null token", () => {
    useSessionStore.getState().setAccessToken(token({ active_tenant_id: "t-1", tenant_ids: ["t-1"], tenant_role: "TM" }));
    expect(useSessionStore.getState()).toMatchObject({ status: "signedIn", userId: "u-1" });
    expect(useSessionStore.getState().claims.tenantRole).toBe("TM");
    useSessionStore.getState().setAccessToken(null);
    expect(useSessionStore.getState()).toMatchObject({ status: "signedOut", userId: null });
  });
});

describe("useOtpStore (Tier 3)", () => {
  it("the background drops the code but keeps the email step; sign-out wipes everything", async () => {
    useOtpStore.getState().codeSent("a@b.co", 0);
    useOtpStore.getState().setCode("123");
    onAppStateChange("background");
    expect(useOtpStore.getState()).toMatchObject({ step: "code", email: "a@b.co", code: "" });
    await runResets("session");
    expect(useOtpStore.getState()).toMatchObject({ step: "email", email: "", code: "", resendAvailableAt: null });
  });
  it("a code may be resent only after 60 s", () => {
    useOtpStore.getState().codeSent("a@b.co", 1000);
    expect(useOtpStore.getState().resendAvailableAt).toBe(61_000);
  });
});

describe("B8a: a staff session owed a password", () => {
  it("is never signed in: no user, no claims, the passwordRequired status", () => {
    useSessionStore.getState().setAccessToken(token({ tenant_ids: [], password_setup_required: true }));
    expect(useSessionStore.getState()).toMatchObject({ status: "passwordRequired", userId: null });
    expect(useSessionStore.getState().claims.activeTenantId).toBeNull();
    useSessionStore.getState().setAccessToken(token({ active_tenant_id: "t-1", tenant_ids: ["t-1"], tenant_role: "TM" }));
    expect(useSessionStore.getState().status).toBe("signedIn");
  });
});

describe("B8a: passwords in the Tier 3 store", () => {
  it("the background drops every password and code; the step and email stay", () => {
    useOtpStore.getState().resetCodeSent("a@b.co", 0);
    useOtpStore.getState().setCode("123456");
    useOtpStore.getState().setNewPassword("correct horse 1");
    useOtpStore.getState().setConfirmPassword("correct horse 1");
    onAppStateChange("background");
    expect(useOtpStore.getState()).toMatchObject({ step: "reset", email: "a@b.co", code: "", newPassword: "", confirmPassword: "" });
    useOtpStore.getState().toPassword("a@b.co", "note");
    useOtpStore.getState().setPassword("pw");
    onAppStateChange("background");
    expect(useOtpStore.getState()).toMatchObject({ step: "password", password: "", notice: "note" });
  });
  it("moving between steps never carries a password along", () => {
    useOtpStore.getState().toPassword("a@b.co");
    useOtpStore.getState().setPassword("pw");
    useOtpStore.getState().resetCodeSent("a@b.co", 0);
    expect(useOtpStore.getState().password).toBe("");
    useOtpStore.getState().backToEmail();
    expect(useOtpStore.getState()).toMatchObject({ step: "email", email: "a@b.co", notice: null });
  });
});
