import { hookVerifierFromEnv } from "../_shared/auth/hook.ts";
import { serviceRpc } from "../_shared/core/db.ts";
import { requireEnv } from "../_shared/core/env.ts";
import { observe } from "../_shared/core/observability.ts";
import { type AuthEmailContext, createSendAuthEmailHandler, parseLimit } from "./handler.ts";
import { resendSender, senderFrom } from "../_shared/messaging/resend.ts";
import { createRedisClientFromEnv, redisKeys } from "../_shared/cache/redis.ts";

// system-flavoured (§3.4): Supabase Auth calls this before any session exists,
// so the sign-in gate (auth_email_context) runs with the service-role key,
// after the hook signature.
const verifyHook = hookVerifierFromEnv("SEND_EMAIL_HOOK_SECRET");
const rpc = serviceRpc();
const siteUrl = requireEnv("AUTH_SITE_URL").replace(/\/$/, "");
const recoveryRedirect = `${siteUrl}/reset-password`;
const extra = (Deno.env.get("AUTH_EMAIL_REDIRECT_URLS") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
// sign-in codes per address, "<count>/<seconds>" (default 5 per 15 minutes); no Redis: off
const [otpLimit, otpWindow] = parseLimit(Deno.env.get("AUTH_EMAIL_OTP_RATE_LIMIT"), [5, 900]);
const redis = createRedisClientFromEnv();

Deno.serve(observe("send-auth-email", createSendAuthEmailHandler({
  verifyHook,
  emailContext: (userId) => rpc<AuthEmailContext>("auth_email_context", { p_user_id: userId }),
  rateLimitSignIn: async (email) => redis.checkRateLimit(await redisKeys.rateLimitOtp(email), otpLimit, otpWindow),
  sendEmail: resendSender({
    apiKey: requireEnv("RESEND_API_KEY"),
    // unset: Resend's sandbox sender, which delivers only to the account owner
    from: senderFrom(Deno.env.get("AUTH_EMAIL_FROM")),
    apiUrl: Deno.env.get("RESEND_API_URL") || undefined,
  }),
  config: {
    // the public Auth URL: inside the local edge runtime SUPABASE_URL is http://kong:8000
    linkBase: Deno.env.get("AUTH_EMAIL_LINK_BASE") || requireEnv("SUPABASE_URL"),
    redirectAllowlist: [siteUrl, recoveryRedirect, ...extra],
    defaultRedirect: siteUrl,
    recoveryRedirect,
  },
})));
