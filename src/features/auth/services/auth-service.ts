// Email-first sign-in (Spec B §9.1): a 6-digit code sent by the Send Email
// hook to a known person only. No SMS, no WhatsApp, no magic link. These
// functions talk to Supabase Auth and nothing else; they hold no state.
//
// B8a (user 2026-12-11): staff sign in with a password; the emailed code is
// for shop owners, POS agents and Monvelo partner members only. The hook
// refuses a code to staff (password_required). A first or forgotten
// password: a reset code by email, then updateUser, then a password sign-in,
// because the server strips a staff session that did not start with one.
import type { AuthError, Session } from "@supabase/supabase-js";
import { supabase } from "@/shared/network/supabase";
import { runResets } from "@/shared/storage/reset-registry";
import { forgetOpenStores } from "@/shared/storage/mmkv";
import { secureAuthStorage } from "@/shared/storage/secure";
import { log } from "@/shared/observability/log";
import { decodeClaims, type Claims } from "./claims";

export type AuthFailureKind =
  | "no_access"
  | "password_required"
  | "invalid_code"
  | "invalid_password"
  | "weak_password"
  | "same_password"
  | "rate_limited"
  | "busy"
  | "network"
  | "unknown";
export type AuthFailure = { kind: AuthFailureKind; message: string };
export type AuthResult = { ok: true } | { ok: false; failure: AuthFailure };

export const AUTH_COPY: Record<AuthFailureKind, string> = {
  no_access: "This email has no Teafair access.",
  password_required: "This account signs in with a password. First time here? Tap “Set or reset password” and we email you a six-digit code.",
  invalid_password: "That email and password do not match. Check them, or set or reset your password.",
  weak_password: "Choose a stronger password: at least 12 characters, with letters and digits.",
  same_password: "That is your current password. Sign in with it, or choose another.",
  invalid_code: "That code is wrong or has expired. Check the latest email, or send a new code.",
  rate_limited: "Too many attempts. Wait a minute, then try again.",
  busy: "Sign-in is busy. Try again in a moment.",
  network: "No connection. Check your network and try again.",
  unknown: "Sign-in failed. Try again.",
};

const fail = (kind: AuthFailureKind): AuthResult => ({ ok: false, failure: { kind, message: AUTH_COPY[kind] } });

/**
 * A refusal Auth explains is an expected outcome, logged at info. Only an
 * unclassified one is a warning (in development a warning raises React
 * Native's on-screen log bar, which is not app UI).
 */
type AuthStep = "request" | "verify" | "password" | "update";
type AuthErrorLike = Pick<AuthError, "status" | "code"> & { message?: string };

/** The Send Email hook's refusal for staff (supabase/functions/send-auth-email, PASSWORD_REQUIRED). */
export const PASSWORD_REQUIRED_MESSAGE = "This account signs in with a password.";

function refused(event: string, error: AuthErrorLike, step: AuthStep): AuthResult {
  const kind = classifyAuthError(error, step);
  (kind === "unknown" ? log.warn : log.info)(event, { status: error.status, code: error.code, kind });
  return fail(kind);
}

/**
 * Something thrown, not a refusal: a failed fetch is no connection; anything
 * else (a missing EXPO_PUBLIC_SUPABASE_URL, a bug) is an error, never
 * reported to the person as their network.
 */
export function classifyThrown(e: unknown): AuthFailureKind {
  const msg = e instanceof Error ? e.message : "";
  return e instanceof TypeError && /network request failed|failed to fetch|load failed/i.test(msg) ? "network" : "unknown";
}

function threw(event: string, e: unknown): AuthResult {
  const kind = classifyThrown(e);
  if (kind === "unknown") log.error(event, { name: e instanceof Error ? e.name : typeof e, message: e instanceof Error ? e.message : String(e) });
  return fail(kind);
}

/** Classifies a Supabase Auth error. The hook refuses an unknown person with 403, and staff (B8a) with 403 and its own words. */
export function classifyAuthError(error: AuthErrorLike | null, step: AuthStep): AuthFailureKind {
  if (!error) return "unknown";
  const code = error.code ?? "";
  if (error.status === 429 || code.startsWith("over_")) return "rate_limited";
  // a hook that did not answer in time (Auth gives it 5 s) is not a refusal
  if (code === "hook_timeout" || code === "hook_payload_over_size_limit") return "busy";
  if (step === "request" && error.status === 403 && error.message === PASSWORD_REQUIRED_MESSAGE) return "password_required";
  if (step === "password" && (code === "invalid_credentials" || error.status === 400)) return "invalid_password";
  if (step === "update" && code === "weak_password") return "weak_password";
  if (step === "update" && code === "same_password") return "same_password";
  if (step === "verify" && (code === "otp_expired" || error.status === 403 || error.status === 401)) return "invalid_code";
  // unknown email: Auth refuses before the hook (422 otp_disabled); a known person
  // without access: the hook refuses (403)
  if (step === "request" && (error.status === 403 || code === "otp_disabled" || code === "user_not_found")) return "no_access";
  if (!error.status) return "network";
  return "unknown";
}

export async function requestCode(email: string): Promise<AuthResult> {
  try {
    const { error } = await supabase().auth.signInWithOtp({ email, options: { shouldCreateUser: false } });
    if (!error) return { ok: true };
    return refused("auth.request_code_refused", error, "request");
  } catch (e) {
    return threw("auth.request_code_threw", e);
  }
}

export async function signInWithPassword(email: string, password: string): Promise<AuthResult> {
  try {
    const { error } = await supabase().auth.signInWithPassword({ email, password });
    if (!error) return { ok: true };
    return refused("auth.password_refused", error, "password");
  } catch (e) {
    return threw("auth.password_threw", e);
  }
}

/**
 * A set-or-reset code by email (GoTrue's recovery). Auth answers alike for an
 * unknown address, so this never says whether an account exists.
 */
export async function requestPasswordCode(email: string): Promise<AuthResult> {
  try {
    const { error } = await supabase().auth.resetPasswordForEmail(email);
    if (!error) return { ok: true };
    return refused("auth.reset_request_refused", error, "request");
  } catch (e) {
    return threw("auth.reset_request_threw", e);
  }
}

/** The reset code: a short session that may only set the password (a staff token carries no tenant). */
export async function verifyPasswordCode(email: string, token: string): Promise<AuthResult> {
  try {
    const { error } = await supabase().auth.verifyOtp({ email, token, type: "recovery" });
    if (!error) return { ok: true };
    return refused("auth.reset_verify_refused", error, "verify");
  } catch (e) {
    return threw("auth.reset_verify_threw", e);
  }
}

/** Sets the password on the reset session. The password is never logged. */
export async function setNewPassword(password: string): Promise<AuthResult> {
  try {
    const { error } = await supabase().auth.updateUser({ password });
    if (!error) return { ok: true };
    return refused("auth.password_update_refused", error, "update");
  } catch (e) {
    return threw("auth.password_update_threw", e);
  }
}

export async function verifyCode(email: string, token: string): Promise<AuthResult> {
  try {
    const { error } = await supabase().auth.verifyOtp({ email, token, type: "email" });
    if (!error) return { ok: true };
    return refused("auth.verify_code_refused", error, "verify");
  } catch (e) {
    return threw("auth.verify_code_threw", e);
  }
}

/** After accept_tenant_invitation or set_active_tenant: the new token carries the new claims. */
export async function refreshSession(): Promise<Session | null> {
  const { data, error } = await supabase().auth.refreshSession();
  if (error) (staleSession(error) ? log.info : log.warn)("auth.refresh_failed", { status: error.status, code: error.code });
  return data.session;
}

/** Waits between refreshes after an accepted invitation: about 6 s in all. */
export const MEMBERSHIP_REFRESH_DELAYS_MS = [0, 400, 800, 1600, 3200] as const;

const pause = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * After accept_tenant_invitation (B2 flake, 2026-12-15): the Custom Access
 * Token Hook can be slow under load, so one refresh may come back without
 * the new tenant (or fail), and the app would show "No access yet" until
 * the next. Refresh again, with backoff, until the token carries a tenant
 * it did not carry before; give up after the last wait and return what the
 * last refresh gave. A refresh token the server no longer knows ends it at
 * once: the person signs in again.
 */
export async function refreshUntilNewMembership(
  delays: readonly number[] = MEMBERSHIP_REFRESH_DELAYS_MS,
  wait: (ms: number) => Promise<void> = pause,
): Promise<{ session: Session | null; claims: Claims; attempts: number; joined: boolean }> {
  const before = decodeClaims((await supabase().auth.getSession()).data.session?.access_token).tenantIds;
  let session: Session | null = null;
  let attempts = 0;
  for (const ms of delays) {
    if (ms > 0) await wait(ms);
    attempts++;
    const { data, error } = await supabase().auth.refreshSession();
    if (error) {
      (staleSession(error) ? log.info : log.warn)("auth.refresh_failed", { status: error.status, code: error.code, attempt: attempts });
      if (staleSession(error)) break;
      continue;
    }
    session = data.session;
    const claims = decodeClaims(session?.access_token);
    if (claims.tenantIds.some((t) => !before.includes(t))) return { session, claims, attempts, joined: true };
  }
  log.warn("auth.membership_refresh_exhausted", { attempts });
  return { session, claims: decodeClaims(session?.access_token), attempts, joined: false };
}

/**
 * A refresh token the server no longer knows (a database reset, a sign-out
 * elsewhere, an expired session) is an expected outcome: the person signs in
 * again. Only an unexplained failure is a warning.
 */
export function staleSession(error: Pick<AuthError, "status" | "code">): boolean {
  return (
    error.code === "refresh_token_not_found" ||
    error.code === "refresh_token_already_used" ||
    error.code === "session_not_found" ||
    error.code === "session_expired" ||
    (error.status === 400 && !error.code)
  );
}

/**
 * The session supabase-js keeps in Tier 1, read as stored, with no refresh.
 * Only for the offline restore below; never sent anywhere.
 */
export async function storedSession(): Promise<unknown> {
  const key = (supabase().auth as unknown as { storageKey?: string }).storageKey;
  if (!key) return null;
  const raw = await secureAuthStorage.getItem(key);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
}

/**
 * Offline cold start (Redmi, 2026-12-09). supabase-js answers "no session"
 * when an expired access token cannot be refreshed, even for want of a
 * network, and the app then showed Sign in with every radio off. It deletes
 * the stored session only when the server refuses the refresh token (a
 * reset, a sign-out elsewhere), never on a network failure. So while Tier 1
 * still holds a session, it stands in: its claims route the app and the
 * queue holds the writes until a refresh succeeds. The server decides every
 * write; a refused refresh token still signs the person out.
 */
export function keptAccessToken(stored: unknown): string | null {
  if (!stored || typeof stored !== "object") return null;
  const s = stored as { access_token?: unknown; refresh_token?: unknown };
  return typeof s.access_token === "string" && s.access_token && typeof s.refresh_token === "string" && s.refresh_token ? s.access_token : null;
}

export async function currentSession(): Promise<Session | null> {
  const { data } = await supabase().auth.getSession();
  return data.session;
}

export function onSessionChange(listener: (session: Session | null) => void): () => void {
  const { data } = supabase().auth.onAuthStateChange((_event, session) => listener(session));
  return () => data.subscription.unsubscribe();
}

/**
 * Sign-out (Spec B §5): every store resets ("session" runs "tenant" first),
 * then Auth drops the session from Tier 1. The user's MMKV namespaces stay,
 * encrypted. The queue check before this arrives with the queue (B4).
 */
export async function signOut(): Promise<void> {
  try {
    await runResets("session");
  } finally {
    forgetOpenStores();
    await supabase().auth.signOut({ scope: "local" });
  }
}

export type OwnProfile = { id: string; fullName: string | null; email: string | null };

export async function readOwnProfile(userId: string): Promise<OwnProfile | null> {
  const { data, error } = await supabase().from("profiles").select("id, full_name, email").eq("id", userId).maybeSingle();
  if (error || !data) return null;
  return { id: data.id, fullName: data.full_name, email: data.email };
}
