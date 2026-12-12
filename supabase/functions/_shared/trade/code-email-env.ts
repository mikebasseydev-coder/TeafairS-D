// Live wiring for the trade delivery code emails (B8b): Resend, with the
// sender TRADE_EMAIL_FROM, else AUTH_EMAIL_FROM, else Resend's sandbox sender.
import { requireEnv } from "../core/env.ts";
import { resendSender, senderFrom } from "../messaging/resend.ts";
import { tradeCodeSender, type TradeCodeSender } from "./code-email.ts";

export function tradeCodeSenderFromEnv(): TradeCodeSender {
  return tradeCodeSender(resendSender({
    apiKey: requireEnv("RESEND_API_KEY"),
    from: senderFrom(Deno.env.get("TRADE_EMAIL_FROM") || Deno.env.get("AUTH_EMAIL_FROM")),
    apiUrl: Deno.env.get("RESEND_API_URL") || undefined,
  }));
}
