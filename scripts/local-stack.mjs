// Shared by the local device tooling (dev-redmi.mjs, auth-otp.mjs): reads the
// running local Supabase stack's values and refuses anything that is not on
// this machine. It never prints a key.
import { execSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";

/** `supabase status -o env` as an object; throws if the local stack is down. */
export function stackEnv() {
  let out;
  try {
    out = execSync("pnpm exec supabase status -o env", { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  } catch {
    throw new Error("the local Supabase stack is not running: start Docker Desktop, then `supabase start`");
  }
  const env = Object.fromEntries(
    out
      .split(/\r?\n/)
      .map((l) => l.match(/^([A-Z_]+)="?(.*?)"?$/))
      .filter(Boolean)
      .map((m) => [m[1], m[2]]),
  );
  if (!env.API_URL) throw new Error("supabase status gave no API_URL: is the local stack running?");
  return env;
}

const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);

/** Throws unless the URL points at this machine. */
export function assertLocal(url) {
  const host = new URL(url).hostname;
  if (!LOCAL_HOSTS.has(host)) throw new Error(`refusing a non-local Supabase URL (${host}); these tools are for the local stack only`);
}

export const FAKE_RESEND_PORT = Number(process.env.FAKE_RESEND_PORT ?? 8097);
export const FAKE_RESEND = `http://127.0.0.1:${FAKE_RESEND_PORT}`;

/** adb from PATH, else from the Android SDK (ANDROID_HOME / ANDROID_SDK_ROOT). */
export function adbPath() {
  const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT;
  const exe = process.platform === "win32" ? "adb.exe" : "adb";
  if (sdk) {
    const p = path.join(sdk, "platform-tools", exe);
    if (existsSync(p)) return p;
  }
  return "adb";
}
