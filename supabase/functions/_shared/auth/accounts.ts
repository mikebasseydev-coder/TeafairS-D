// G1 (user ruling 2026-12-16): the one place that creates a Teafair account.
//
// R46: this uses the secret key (the Auth Admin API), so only the reviewed
// function `account-invite` may import it (`_tests/service-role-guard.test.ts`),
// and only after `begin_account_invite`, on the inviter's own JWT, has
// allowed the request. The account gets a confirmed email, no password and no
// membership: the invite RPC that follows, again on the inviter's JWT, adds
// the INVITED membership; the person then sets a password with the emailed
// reset code (B8a) or signs in with a code (shop owners, POS agents).
import { createClient } from "../core/deps-supabase.ts";
import { requireEnv } from "../core/env.ts";
import { GatewayError } from "../core/errors.ts";
import { secretKey } from "../core/keys.ts";

/** "created": a new account; "exists": GoTrue already had one for that email (a retry or a race). */
export type AccountOutcome = "created" | "exists";

export type CreateAccount = (email: string, fullName: string | null) => Promise<AccountOutcome>;

/** The admin call, narrowed to what this module needs (tests pass a fake). */
export type AdminCreateUser = (attrs: {
  email: string;
  email_confirm: true;
  user_metadata?: Record<string, string>;
}) => Promise<{ error: { status?: number; code?: string } | null }>;

export function createAccountWith(createUser: AdminCreateUser): CreateAccount {
  return async (email, fullName) => {
    const { error } = await createUser({
      email,
      email_confirm: true,
      ...(fullName ? { user_metadata: { full_name: fullName } } : {}),
    });
    if (!error) return "created";
    if (error.code === "email_exists" || error.code === "user_already_exists") return "exists";
    // never the address or GoTrue's message (it may echo it)
    console.error("account-invite: account creation failed", { status: error.status ?? null, code: error.code ?? null });
    throw new GatewayError(503, "ACCOUNT_CREATION_FAILED", "The account could not be created. Please try again.");
  };
}

export function createAccountFromEnv(): CreateAccount {
  const admin = createClient(requireEnv("SUPABASE_URL"), secretKey(), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return createAccountWith((attrs) => admin.auth.admin.createUser(attrs));
}
