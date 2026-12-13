// pnpm dev:redmi: one command for a physical-device session on the local stack
// (the Redmi 14C or any Android phone with the com.teafair.rtm debug build).
//
//   1. checks the phone is connected over adb and the app is installed, then
//      tunnels Metro (8081), the local Supabase API (54321) and the fake Resend
//      (8097) to it with `adb reverse`, and keeps them up: every 2 s it checks
//      `adb reverse --list` and restores a tunnel the phone lost (turning
//      Airplane Mode off can reset the USB link and adbd with it; Redmi check,
//      2026-12-10; scripts/adb-tunnels.mjs);
//   2. runs, with labelled output: scripts/fake-resend.mjs, the Edge Functions
//      with supabase/functions/.env.app.local (written by api-test-env.mjs
//      --app: Resend points at the fake, so the sign-in hook sends locally and
//      never reaches live Resend; with --redis, Redis is the local sidecar),
//      and Metro. Before the functions it starts (or reuses) the Redis sidecar
//      in docker-compose.redis.yml; if that fails the functions run without
//      Redis, which every Redis use survives (fail-open);
//   3. once Metro answers and the auth hooks are warm, force-stops the app and
//      starts it, so it loads its bundle from Metro and never falls back to
//      the (absent) embedded bundle (`loadJSBundleFromAssets`).
//
// Needs `supabase start` first (Docker Desktop). A fake Resend or Metro already
// running on its port is reused. Ctrl+C stops everything this started.
// Options: ANDROID_SERIAL=<id> picks one phone when several are attached.
import { execFileSync, execSync, spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { watchTunnels } from "./adb-tunnels.mjs";
import { adbPath, assertLocal, FAKE_RESEND, FAKE_RESEND_PORT, stackEnv } from "./local-stack.mjs";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const PACKAGE = "com.teafair.rtm";
const METRO_PORT = 8081;
const API_PORT = 54321;
const METRO = `http://127.0.0.1:${METRO_PORT}`;

const COLORS = { redmi: 35, resend: 36, functions: 33, metro: 32, redis: 31 };
const say = (label, line) => process.stdout.write(`\x1b[${COLORS[label] ?? 37}m[${label}]\x1b[0m ${line}\n`);
const die = (msg) => {
  say("redmi", `\x1b[31m${msg}\x1b[0m`);
  shutdown(1);
};

// ---- adb ------------------------------------------------------------------
const ADB = adbPath();
let serial = process.env.ANDROID_SERIAL;
const adb = (...a) => execFileSync(ADB, serial ? ["-s", serial, ...a] : a, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });

function pickDevice() {
  let out;
  try {
    out = execFileSync(ADB, ["devices"], { encoding: "utf8" });
  } catch {
    throw new Error("adb not found: install Android platform-tools or set ANDROID_HOME");
  }
  const rows = out.split(/\r?\n/).slice(1).map((l) => l.trim().split(/\s+/)).filter((r) => r[0]);
  const ready = rows.filter((r) => r[1] === "device").map((r) => r[0]);
  const odd = rows.filter((r) => r[1] !== "device");
  if (serial) {
    if (!ready.includes(serial)) throw new Error(`ANDROID_SERIAL=${serial} is not connected and authorised`);
    return;
  }
  if (ready.length === 0) {
    const hint = odd.some((r) => r[1] === "unauthorized") ? " (accept the USB debugging prompt on the phone)" : "";
    throw new Error(`no phone over adb${hint}: plug it in with USB debugging on`);
  }
  if (ready.length > 1) throw new Error(`several phones attached (${ready.join(", ")}): set ANDROID_SERIAL`);
  serial = ready[0];
}

// ---- local checks -----------------------------------------------------------
function checkAppEnv() {
  let url = "";
  try {
    url = readFileSync(path.join(ROOT, ".env.local"), "utf8").match(/^EXPO_PUBLIC_SUPABASE_URL\s*=\s*"?([^"\r\n]+)/m)?.[1] ?? "";
  } catch {
    /* no .env.local */
  }
  if (!url) throw new Error(".env.local has no EXPO_PUBLIC_SUPABASE_URL: point it at http://127.0.0.1:54321 with the local publishable key");
  assertLocal(url);
}

const answers = async (url, ms = 1000) => {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(ms) });
    return await r.text();
  } catch {
    return null;
  }
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// The stack's gateway (Kong) must answer before anything else starts. Docker
// Desktop can drop a running container's host port bindings (after sleep or a
// WSL/network restart): the containers stay "healthy" but nothing listens on
// 54321, so `functions serve` prints "Serving" while every request is refused.
const GATEWAY_HINT =
  "Docker has likely dropped the stack's port bindings (`docker port supabase_kong_<project>` shows none). " +
  "Restart the gateway with `docker restart supabase_kong_teafair`, or the stack with `supabase stop && supabase start`.";
async function gatewayStatus(apiUrl, ms = 3000) {
  try {
    const r = await fetch(`${apiUrl}/auth/v1/health`, { signal: AbortSignal.timeout(ms) });
    return `HTTP ${r.status}`;
  } catch {
    return null;
  }
}
async function assertGateway(apiUrl) {
  if ((await gatewayStatus(apiUrl)) === null) throw new Error(`nothing answers on ${apiUrl}. ${GATEWAY_HINT}`);
}

/** One call to a function: its status, or why there was none. */
async function callFunction(apiUrl, fn, ms) {
  try {
    const r = await fetch(`${apiUrl}/functions/v1/${fn}`, { method: "POST", body: "{}", signal: AbortSignal.timeout(ms) });
    await r.body?.cancel();
    return { status: r.status, why: `HTTP ${r.status}` };
  } catch (e) {
    const code = e?.cause?.code ?? e?.name ?? "error";
    return { status: 0, why: code === "TimeoutError" ? `no answer within ${ms / 1000} s` : String(code) };
  }
}

// ---- Redis sidecar (docker-compose.redis.yml) ---------------------------------
const REDIS_HTTP = "http://127.0.0.1:8079";
const REDIS_LOCAL_TOKEN = "teafair-local-redis-token"; // the compose file's fixed local token, not a secret
async function redisAnswers() {
  try {
    const r = await fetch(REDIS_HTTP, {
      method: "POST",
      headers: { authorization: `Bearer ${REDIS_LOCAL_TOKEN}`, "content-type": "application/json" },
      body: '["PING"]',
      signal: AbortSignal.timeout(1000),
    });
    return (await r.json())?.result === "PONG";
  } catch {
    return false;
  }
}
/** Starts or reuses the sidecar; false (with a note) if Docker or compose is not usable. */
async function ensureRedis() {
  if (await redisAnswers()) {
    say("redis", "sidecar already running on 8079, reused");
    return true;
  }
  try {
    execSync("docker compose -f docker-compose.redis.yml up -d", { cwd: ROOT, stdio: ["ignore", "ignore", "pipe"] });
  } catch (e) {
    say("redis", `could not start the sidecar (${String(e.stderr ?? e.message).trim().split(/\r?\n/).pop()}); functions run without Redis`);
    return false;
  }
  for (let i = 0; i < 30; i++) {
    if (await redisAnswers()) {
      say("redis", "sidecar up on 127.0.0.1:8079 (redis:7-alpine, 32 MB, volatile-lru)");
      return true;
    }
    await sleep(1000);
  }
  say("redis", "sidecar did not answer within 30 s; functions run without Redis");
  return false;
}

// ---- children ---------------------------------------------------------------
const children = [];
let stopping = false;
let stopTunnels = () => {};
let stopMail = () => {};

// A reused fake Resend (started elsewhere) logs to its own terminal, so its
// new emails are read from GET /emails every 2 s and printed here, code and
// all. An older fake without GET /emails is reported, not silently ignored.
async function echoEmails() {
  const list = async () => {
    try {
      const r = await fetch(`${FAKE_RESEND}/emails`, { signal: AbortSignal.timeout(1000) });
      return r.ok ? await r.json() : null;
    } catch {
      return null;
    }
  };
  const first = await list();
  if (!Array.isArray(first)) {
    say("resend", "the running fake Resend is an older version without GET /emails: stop it (Ctrl+C in its terminal) and re-run dev:redmi");
    return () => {};
  }
  const seen = new Set(first.map((e) => e.id ?? e.at));
  const timer = setInterval(async () => {
    const now = await list();
    if (!Array.isArray(now)) return;
    for (const e of [...now].reverse()) {
      const id = e.id ?? e.at;
      if (seen.has(id)) continue;
      seen.add(id);
      const code = /\b(\d{6})\b/.exec(String(e.text ?? ""))?.[1];
      say("resend", `email to ${(e.to ?? []).join(", ")}: "${e.subject}"${code ? `  code ${code}` : ""}`);
    }
  }, 2000);
  return () => clearInterval(timer);
}

function run(label, command, { critical = true } = {}) {
  const child = spawn(command, { cwd: ROOT, shell: true, env: { ...process.env, FORCE_COLOR: "1" }, stdio: ["ignore", "pipe", "pipe"], detached: process.platform !== "win32" });
  children.push(child);
  let conflict = false;
  for (const stream of [child.stdout, child.stderr]) {
    let buf = "";
    stream.on("data", (d) => {
      buf += d.toString();
      const lines = buf.split(/\r?\n/);
      buf = lines.pop() ?? "";
      for (const l of lines) {
        if (!l.trim()) continue;
        say(label, l);
        if (/supabase_edge_runtime_\w+.{0,4} is already in use/.test(l)) conflict = true;
      }
    });
  }
  child.on("exit", (code) => {
    if (stopping) return;
    say(label, `exited (${code})`);
    if (conflict) {
      die(
        "another `supabase functions serve` is already running (another terminal?). Stop it and re-run: " +
          "dev:redmi serves with supabase/functions/.env.app.local, whose Resend is the fake. " +
          "(`--env-file supabase/.env` is config.toml's file, not the functions' env.)",
      );
    } else if (critical) die(`${label} stopped; shutting down`);
  });
  return child;
}

function shutdown(code = 0) {
  if (stopping) return;
  stopping = true;
  stopTunnels();
  stopMail();
  for (const c of children) {
    if (c.exitCode !== null || !c.pid) continue;
    try {
      if (process.platform === "win32") execSync(`taskkill /pid ${c.pid} /T /F`, { stdio: "ignore" });
      else process.kill(-c.pid, "SIGINT");
    } catch {
      c.kill();
    }
  }
  process.exit(code);
}
process.on("SIGINT", () => shutdown(0));
process.on("SIGTERM", () => shutdown(0));

// ---- main -------------------------------------------------------------------
try {
  pickDevice();
  const model = adb("shell", "getprop", "ro.product.model").trim();
  say("redmi", `phone ${serial} (${model || "unknown model"})`);
  if (!adb("shell", "pm", "path", PACKAGE).includes("package:")) {
    throw new Error(`${PACKAGE} is not installed on the phone: build it once with \`pnpm android\``);
  }
  checkAppEnv();
  const env = stackEnv();
  assertLocal(env.API_URL);
  await assertGateway(env.API_URL);

  for (const port of [METRO_PORT, API_PORT, FAKE_RESEND_PORT]) adb("reverse", `tcp:${port}`, `tcp:${port}`);
  say("redmi", `adb reverse ${METRO_PORT}, ${API_PORT}, ${FAKE_RESEND_PORT} (kept up while this runs)`);
  stopTunnels = watchTunnels({ adb: ADB, serial, ports: [METRO_PORT, API_PORT, FAKE_RESEND_PORT], say: (l) => say("redmi", l) });

  if ((await answers(`${FAKE_RESEND}/`)) === "fake resend") {
    say("resend", `already running on ${FAKE_RESEND_PORT}, reused`);
    // its own log is in another terminal: print its new emails here
    stopMail = await echoEmails();
  } else run("resend", "node scripts/fake-resend.mjs");
  say("resend", `sign-in and delivery codes print here; every email: ${FAKE_RESEND}/emails`);

  const redis = await ensureRedis();
  execSync(`node scripts/api-test-env.mjs --app${redis ? " --redis" : ""}`, { cwd: ROOT, stdio: "inherit" });
  run("functions", "pnpm exec supabase functions serve --env-file supabase/functions/.env.app.local");

  const metroUp = (await answers(`${METRO}/status`))?.includes("packager-status:running");
  if (metroUp) say("metro", `already running on ${METRO_PORT}, reused`);
  else run("metro", `pnpm exec expo start --port ${METRO_PORT}`);

  // Metro ready
  for (let i = 0; ; i++) {
    if ((await answers(`${METRO}/status`))?.includes("packager-status:running")) break;
    if (i > 180) throw new Error("Metro did not answer within 3 minutes");
    await sleep(1000);
  }
  say("redmi", "Metro is ready");

  // functions ready and the two auth hooks warm (Auth gives a hook 5 s; a cold
  // worker can take longer). Any answer below 500 means the worker is up: an
  // unsigned call is refused by the hook itself. A deadline in wall time, and
  // the gateway re-checked on every refusal so a lost port fails at once.
  const deadline = Date.now() + 3 * 60_000;
  let last = "no attempt";
  for (let i = 0; ; i++) {
    const r = await callFunction(env.API_URL, "send-auth-email", 10_000);
    if (r.status > 0 && r.status < 500) break;
    last = r.why;
    if (r.status === 0 && (await gatewayStatus(env.API_URL)) === null) {
      throw new Error(`the gateway at ${env.API_URL} stopped answering (${r.why}). ${GATEWAY_HINT}`);
    }
    if (i > 0 && i % 10 === 0) say("redmi", `waiting for the Edge Functions (last: ${last})`);
    if (Date.now() > deadline) throw new Error(`the Edge Functions did not come up within 3 minutes (last: ${last})`);
    await sleep(1000);
  }
  await Promise.all(["auth-verify-claims", "send-auth-email"].flatMap((fn) => [callFunction(env.API_URL, fn, 15_000), callFunction(env.API_URL, fn, 15_000)]));
  say("redmi", "Edge Functions are up; auth hooks warm");

  adb("shell", "am", "force-stop", PACKAGE);
  adb("shell", "am", "start", "-n", `${PACKAGE}/.MainActivity`);
  say("redmi", `started ${PACKAGE}. Sign-in codes: \`pnpm auth:otp <email>\` (or "Fill code" on the code screen). Ctrl+C stops all.`);
} catch (e) {
  die(e instanceof Error ? e.message : String(e));
}
