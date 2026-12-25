import { hookVerifierFromEnv } from "../_shared/auth/hook.ts";
import { serviceRestRpc } from "../_shared/core/rest-rpc.ts";
import { createAuthHookHandler } from "./handler.ts";
// Supabase Auth waits 5 s for this hook, a new worker's build included. With
// the Sentry SDK, Upstash Redis and supabase-js in its graph, a new local
// worker took 4-8 s (2026-12-25). So: telemetry.ts, not observability.ts (no
// Sentry), and serviceRestRpc() over fetch, not db.ts's serviceRpc().
// module-graph.test.ts keeps it that way.
import { observe } from "../_shared/core/telemetry.ts";

// system-flavoured (§3.4): no user JWT exists yet, so the claims are read
// with the service-role key — the only non-webhook place it appears.
const verifyHook = hookVerifierFromEnv("AUTH_HOOK_SECRET");
const rpc = serviceRestRpc();

Deno.serve(observe("auth-verify-claims", createAuthHookHandler({
  verifyHook,
  claimsFor: (userId, methods) =>
    rpc<Record<string, unknown>>("access_token_claims", { p_user_id: userId, p_methods: methods }),
})));
