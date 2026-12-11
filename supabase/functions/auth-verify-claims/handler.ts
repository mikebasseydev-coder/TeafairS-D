// Spec A §4.4 — Custom Access Token Hook. Supabase Auth calls this, signed
// with Standard Webhooks, every time it mints an access token. The claim rules
// live in public.access_token_claims (pgTAP-tested); this is the HTTP shell.
// Claims PROPOSE; every RPC re-checks tenant_users live.
//
// B8a (2026-12-11): the session's sign-in methods (the amr claim, kept on
// every refresh; else this mint's authentication_method) go to
// access_token_claims, which strips a staff session that did not start with
// a password. An event with neither sends an empty list: stripped for staff,
// never "unchecked".
import { hookError, type HookVerifier } from "../_shared/auth/hook.ts";
import { z } from "../_shared/core/deps.ts";
import { json } from "../_shared/core/http.ts";

export type AuthHookDeps = {
  verifyHook: HookVerifier;
  claimsFor: (userId: string, methods: string[]) => Promise<Record<string, unknown>>;
};

const hookEvent = z.object({
  user_id: z.string().uuid(),
  claims: z.record(z.unknown()),
  authentication_method: z.string().optional().nullable(),
}).passthrough();

/** The sign-in methods of the session: every amr entry's method, else this mint's method. */
export function signInMethods(claims: Record<string, unknown>, authenticationMethod?: string | null): string[] {
  const amr = Array.isArray(claims.amr) ? claims.amr : [];
  const methods = amr
    .map((e) => (e && typeof e === "object" ? (e as { method?: unknown }).method : e))
    .filter((m): m is string => typeof m === "string" && m.length > 0);
  if (methods.length > 0) return [...new Set(methods)];
  return authenticationMethod && authenticationMethod !== "token_refresh" ? [authenticationMethod] : [];
}

export function createAuthHookHandler(deps: AuthHookDeps): (req: Request) => Promise<Response> {
  return async (req) => {
    const payload = await req.text();

    let signed: unknown;
    try {
      signed = deps.verifyHook(payload, Object.fromEntries(req.headers));
    } catch {
      return hookError(401, "invalid hook signature");
    }

    const event = hookEvent.safeParse(signed);
    if (!event.success) return hookError(400, "unexpected hook payload");

    try {
      const methods = signInMethods(event.data.claims, event.data.authentication_method);
      const tenant = await deps.claimsFor(event.data.user_id, methods);
      const appMetadata = { ...((event.data.claims.app_metadata as Record<string, unknown>) ?? {}), ...tenant };
      return json(200, { claims: { ...event.data.claims, app_metadata: appMetadata } });
    } catch (e) {
      console.error("access_token_claims failed", e);
      return hookError(500, "could not load tenant claims");
    }
  };
}
