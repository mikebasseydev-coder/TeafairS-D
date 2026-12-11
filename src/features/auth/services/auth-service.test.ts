import { __setSupabaseForTest } from "@/shared/network/supabase";
import { __clearResetsForTest, registerReset } from "@/shared/storage/reset-registry";
import { setLogSink, type LogLevel } from "@/shared/observability/log";
import {
  AUTH_COPY,
  classifyAuthError,
  classifyThrown,
  keptAccessToken,
  refreshSession,
  requestCode,
  requestPasswordCode,
  setNewPassword,
  signInWithPassword,
  signOut,
  staleSession,
  verifyCode,
  verifyPasswordCode,
} from "./auth-service";

afterEach(() => {
  setLogSink(() => {});
  __setSupabaseForTest(null);
  __clearResetsForTest();
});

describe("auth error classification (Spec B §9.1)", () => {
  it("an unknown person refused by the hook is no access", () => {
    expect(classifyAuthError({ status: 403, code: undefined }, "request")).toBe("no_access");
  });
  it("a wrong or expired code is invalid", () => {
    expect(classifyAuthError({ status: 403, code: "otp_expired" }, "verify")).toBe("invalid_code");
  });
  it("an unknown email (Auth's own 422 otp_disabled) is no access", () => {
    expect(classifyAuthError({ status: 422, code: "otp_disabled" }, "request")).toBe("no_access");
  });
  it("a hook timeout is busy, never no access", () => {
    expect(classifyAuthError({ status: 422, code: "hook_timeout" }, "request")).toBe("busy");
    expect(classifyAuthError({ status: 422, code: "hook_timeout" }, "verify")).toBe("busy");
  });
  it("rate limits are named", () => {
    expect(classifyAuthError({ status: 429, code: "over_email_send_rate_limit" }, "request")).toBe("rate_limited");
  });
  it("the copy for no access is the access message", () => {
    expect(AUTH_COPY.no_access).toBe("This email has no Teafair access.");
  });
});

describe("the email-first calls", () => {
  it("never creates a user and asks for an email code", async () => {
    const signInWithOtp = jest.fn().mockResolvedValue({ error: null });
    const verifyOtp = jest.fn().mockResolvedValue({ error: null });
    __setSupabaseForTest({ auth: { signInWithOtp, verifyOtp } } as never);
    expect(await requestCode("a@b.co")).toEqual({ ok: true });
    expect(signInWithOtp).toHaveBeenCalledWith({ email: "a@b.co", options: { shouldCreateUser: false } });
    expect(await verifyCode("a@b.co", "123456")).toEqual({ ok: true });
    expect(verifyOtp).toHaveBeenCalledWith({ email: "a@b.co", token: "123456", type: "email" });
  });
  it("a thrown fetch is a network failure", async () => {
    __setSupabaseForTest({ auth: { signInWithOtp: jest.fn().mockRejectedValue(new TypeError("Network request failed")) } } as never);
    expect(await requestCode("a@b.co")).toEqual({ ok: false, failure: { kind: "network", message: AUTH_COPY.network } });
  });
  it("a missing configuration is never reported as the person's network", async () => {
    // no client injected and no EXPO_PUBLIC_SUPABASE_URL: supabase() throws
    const lines: [LogLevel, string][] = [];
    setLogSink((level, message) => void lines.push([level, message]));
    const res = await requestCode("a@b.co");
    expect(res).toEqual({ ok: false, failure: { kind: "unknown", message: AUTH_COPY.unknown } });
    expect(lines).toEqual([["error", "auth.request_code_threw"]]);
  });
  it("only thrown fetch failures are network", () => {
    expect(classifyThrown(new TypeError("Failed to fetch"))).toBe("network");
    expect(classifyThrown(new Error("EXPO_PUBLIC_SUPABASE_URL and … must be set"))).toBe("unknown");
    expect(classifyThrown("x")).toBe("unknown");
  });
});

describe("logging (expected refusals raise no development warning)", () => {
  it("a classified refusal logs at info, an unclassified one at warn", async () => {
    const lines: [LogLevel, string][] = [];
    setLogSink((level, message) => void lines.push([level, message]));
    const signInWithOtp = jest
      .fn()
      .mockResolvedValueOnce({ error: { status: 422, code: "otp_disabled" } })
      .mockResolvedValueOnce({ error: { status: 500, code: "unexpected_failure" } });
    __setSupabaseForTest({ auth: { signInWithOtp } } as never);
    await requestCode("a@b.co");
    await requestCode("a@b.co");
    expect(lines).toEqual([
      ["info", "auth.request_code_refused"],
      ["warn", "auth.request_code_refused"],
    ]);
  });

  it("a stale session after a database reset logs at info; an unexplained refresh failure at warn", async () => {
    expect(staleSession({ status: 400, code: "refresh_token_not_found" })).toBe(true);
    expect(staleSession({ status: 403, code: "session_not_found" })).toBe(true);
    expect(staleSession({ status: 500, code: "unexpected_failure" })).toBe(false);
    const lines: [LogLevel, string][] = [];
    setLogSink((level, message) => void lines.push([level, message]));
    const refresh = jest
      .fn()
      .mockResolvedValueOnce({ data: { session: null }, error: { status: 400, code: "refresh_token_not_found" } })
      .mockResolvedValueOnce({ data: { session: null }, error: { status: 500, code: "unexpected_failure" } });
    __setSupabaseForTest({ auth: { refreshSession: refresh } } as never);
    await refreshSession();
    await refreshSession();
    expect(lines).toEqual([
      ["info", "auth.refresh_failed"],
      ["warn", "auth.refresh_failed"],
    ]);
  });
});

describe("sign-out (Spec B §5)", () => {
  it("runs every reset before Auth drops the session", async () => {
    const order: string[] = [];
    registerReset("tenant", "t", () => void order.push("tenant"));
    registerReset("session", "s", () => void order.push("session"));
    __setSupabaseForTest({ auth: { signOut: jest.fn(async () => void order.push("auth.signOut")) } } as never);
    await signOut();
    expect(order).toEqual(["tenant", "session", "auth.signOut"]);
  });
});

describe("the session kept offline (Redmi cold start, 2026-12-09)", () => {
  it("stands in while Tier 1 still holds the session supabase-js kept after a network failure", () => {
    expect(keptAccessToken({ access_token: "a.b.c", refresh_token: "r", expires_at: 1 })).toBe("a.b.c");
  });
  it("is nothing once supabase-js removed it (a refused refresh token, a sign-out) or it is malformed", () => {
    expect(keptAccessToken(null)).toBeNull();
    expect(keptAccessToken("a.b.c")).toBeNull();
    expect(keptAccessToken({ access_token: "a.b.c" })).toBeNull();
    expect(keptAccessToken({ access_token: "", refresh_token: "r" })).toBeNull();
    expect(keptAccessToken({ access_token: 1, refresh_token: "r" })).toBeNull();
  });
});

describe("B8a: staff sign in with a password", () => {
  it("the hook's refusal of a code to staff is password_required, by its exact words only", () => {
    expect(classifyAuthError({ status: 403, code: undefined, message: "This account signs in with a password." }, "request")).toBe("password_required");
    expect(classifyAuthError({ status: 403, code: undefined, message: "This email has no Teafair access." }, "request")).toBe("no_access");
  });
  it("wrong credentials, a weak password and the same password are named", () => {
    expect(classifyAuthError({ status: 400, code: "invalid_credentials" }, "password")).toBe("invalid_password");
    expect(classifyAuthError({ status: 422, code: "weak_password" }, "update")).toBe("weak_password");
    expect(classifyAuthError({ status: 422, code: "same_password" }, "update")).toBe("same_password");
  });
  it("calls Auth's password sign-in, the recovery email and code, and the password update", async () => {
    const auth = {
      signInWithPassword: jest.fn().mockResolvedValue({ error: null }),
      resetPasswordForEmail: jest.fn().mockResolvedValue({ error: null }),
      verifyOtp: jest.fn().mockResolvedValue({ error: null }),
      updateUser: jest.fn().mockResolvedValue({ error: null }),
    };
    __setSupabaseForTest({ auth } as never);
    expect(await signInWithPassword("a@b.co", "correct horse 1")).toEqual({ ok: true });
    expect(auth.signInWithPassword).toHaveBeenCalledWith({ email: "a@b.co", password: "correct horse 1" });
    expect(await requestPasswordCode("a@b.co")).toEqual({ ok: true });
    expect(auth.resetPasswordForEmail).toHaveBeenCalledWith("a@b.co");
    expect(await verifyPasswordCode("a@b.co", "123456")).toEqual({ ok: true });
    expect(auth.verifyOtp).toHaveBeenCalledWith({ email: "a@b.co", token: "123456", type: "recovery" });
    expect(await setNewPassword("correct horse 2")).toEqual({ ok: true });
    expect(auth.updateUser).toHaveBeenCalledWith({ password: "correct horse 2" });
  });
  it("a refused password is logged by event and status only, never the password", async () => {
    const lines: [LogLevel, string, unknown][] = [];
    setLogSink((level, message, data) => void lines.push([level, message, data]));
    __setSupabaseForTest({ auth: { signInWithPassword: jest.fn().mockResolvedValue({ error: { status: 400, code: "invalid_credentials" } }) } } as never);
    expect(await signInWithPassword("a@b.co", "secret-pass-123")).toEqual({
      ok: false,
      failure: { kind: "invalid_password", message: AUTH_COPY.invalid_password },
    });
    expect(JSON.stringify(lines)).not.toContain("secret-pass-123");
    expect(lines[0]?.[1]).toBe("auth.password_refused");
  });
});
