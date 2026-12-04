import { devFakeResendUrl } from "./DevCodeFill";

describe("devFakeResendUrl (dev sign-in helper guard)", () => {
  it("points at the fake Resend for a local stack", () => {
    expect(devFakeResendUrl("http://127.0.0.1:54321")).toBe("http://127.0.0.1:8097");
    expect(devFakeResendUrl("http://localhost:54321")).toBe("http://localhost:8097");
    expect(devFakeResendUrl("http://10.0.2.2:54321")).toBe("http://10.0.2.2:8097");
  });

  it("is off for any hosted or unknown stack", () => {
    expect(devFakeResendUrl("https://vwmjyfjdwrohfizljxrq.supabase.co")).toBeNull();
    expect(devFakeResendUrl("https://127.0.0.1:54321")).toBeNull();
    expect(devFakeResendUrl("http://192.168.1.10:54321")).toBeNull();
    expect(devFakeResendUrl("not a url")).toBeNull();
    expect(devFakeResendUrl(undefined)).toBeNull();
  });

  it("is off outside development", () => {
    const g = globalThis as { __DEV__?: boolean };
    const was = g.__DEV__;
    g.__DEV__ = false;
    try {
      expect(devFakeResendUrl("http://127.0.0.1:54321")).toBeNull();
    } finally {
      g.__DEV__ = was;
    }
  });
});
