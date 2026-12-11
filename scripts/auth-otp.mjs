// pnpm auth:otp [email] [--mint] [--adb] [--no-copy]
//
// Local only. Prints the newest six-digit sign-in code for an address and
// copies it to the clipboard, so a device session needs no email tab.
//
//   default   the newest code the Send Email hook sent to scripts/fake-resend.mjs
//             (running under `pnpm dev:redmi`); if there is none, it mints one
//   --mint    mint a fresh code through the local Auth admin API
//             (generate_link): no email is sent, so neither the hook nor
//             GoTrue's 60 s resend limit is involved. A minted code replaces
//             any code sent before it. It skips the Send Email hook's
//             access check, so it works for any existing local user; it
//             refuses an address with no account (generate_link would
//             create one). B8a: staff sign in with a password, so for a
//             staff address it mints a reset code (type recovery) for the
//             app's "Set or reset password" step instead; a sign-in code
//             would only give a session the server strips.
//   --adb     also type the code into the focused field on the connected phone
//   --no-copy do not touch the clipboard
//
// It refuses any Supabase URL that is not on this machine and never prints a key.
import { execFileSync, execSync } from "node:child_process";
import postgres from "postgres";
import { adbPath, assertLocal, FAKE_RESEND, stackEnv } from "./local-stack.mjs";

const args = process.argv.slice(2);
const flag = (f) => args.includes(f);
const email = (args.find((a) => !a.startsWith("--")) ?? "redmi-tm@rtm.local").trim().toLowerCase();

/** The newest code fake-resend holds for the address, or null if none (or it is not running). */
async function codeFromFakeResend() {
  try {
    const res = await fetch(`${FAKE_RESEND}/__emails?to=${encodeURIComponent(email)}`, { signal: AbortSignal.timeout(1500) });
    if (!res.ok) return null;
    const mails = await res.json();
    const newest = mails.filter((m) => m.to.includes(email)).at(-1);
    const code = newest?.text?.match(/\b(\d{6})\b/)?.[1];
    return code ? { code, at: newest.at } : null;
  } catch {
    return null;
  }
}

/** magiclink (a sign-in code) or, for staff since B8a, recovery (a reset code). */
let mintType = "magiclink";

/** Mints a code with the local admin API; no email is sent. */
async function mintCode() {
  const env = stackEnv();
  assertLocal(env.API_URL);
  // generate_link creates an account for an unknown address (the admin API
  // ignores enable_signup = false), so mint only for an existing user
  if (!env.DB_URL) throw new Error("supabase status gave no DB_URL");
  assertLocal(env.DB_URL.replace(/^postgres(ql)?:/, "http:"));
  const sql = postgres(env.DB_URL, { max: 1, onnotice: () => {} });
  try {
    const [user] = await sql`
      select public.auth_sign_in_method(id) as method from auth.users where lower(email) = ${email} and deleted_at is null`;
    if (!user) throw new Error(`${email} has no local account; invite them first (no code minted, no account created)`);
    mintType = user.method === "PASSWORD" ? "recovery" : "magiclink";
  } finally {
    await sql.end();
  }
  // the legacy service_role JWT works as both headers; an sb_secret_ key goes in apikey only
  const jwt = env.SERVICE_ROLE_KEY;
  const headers = { "content-type": "application/json", apikey: jwt || env.SECRET_KEY };
  if (jwt) headers.authorization = `Bearer ${jwt}`;
  if (!headers.apikey) throw new Error("supabase status gave no local secret key");
  const res = await fetch(`${env.API_URL}/auth/v1/admin/generate_link`, {
    method: "POST",
    headers,
    body: JSON.stringify({ type: mintType, email }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const why = body.msg ?? body.message ?? body.error_description ?? res.statusText;
    throw new Error(`Auth refused to mint a code for ${email} (${res.status}: ${why}); does the user exist locally?`);
  }
  const code = body.email_otp ?? body.properties?.email_otp;
  if (!code) throw new Error("Auth answered without an email_otp");
  return code;
}

function copy(code) {
  const cmd = process.platform === "win32" ? "clip" : process.platform === "darwin" ? "pbcopy" : "xclip -selection clipboard";
  try {
    execSync(cmd, { input: code, stdio: ["pipe", "ignore", "ignore"] });
    return true;
  } catch {
    return false;
  }
}

function typeOnPhone(code) {
  try {
    execFileSync(adbPath(), ["shell", "input", "text", code], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

try {
  let code;
  let source;
  const sent = flag("--mint") ? null : await codeFromFakeResend();
  if (sent) {
    code = sent.code;
    const ago = Math.round((Date.now() - sent.at) / 1000);
    source = `sent by the hook ${ago} s ago`;
    if (ago > 3600) source += " (older than the 1 h expiry; use --mint)";
  } else {
    code = await mintCode();
    source = flag("--mint") ? "minted (no email sent)" : "minted (fake Resend held no code for this address)";
    if (mintType === "recovery") source += "; a reset code: staff sign in with a password, so use it on Set or reset password";
  }
  const notes = [source];
  if (!flag("--no-copy")) notes.push(copy(code) ? "copied" : "clipboard unavailable");
  if (flag("--adb")) notes.push(typeOnPhone(code) ? "typed on the phone" : "adb typing failed");
  console.log(`${code}  ${email}  (${notes.join("; ")})`);
} catch (e) {
  console.error(`auth:otp: ${e instanceof Error ? e.message : e}`);
  process.exit(1);
}
