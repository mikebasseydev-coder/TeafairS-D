// B8b — the shop owner's trade delivery code goes by email (as A6 §23.6 does
// for Monvelo). The database draws the code and names the owner's verified
// sign-in address; this module only words and sends it. The copy is fixed
// text plus the code: no shop, depot, amount or tenant is named, and nothing a
// user typed is rendered. Neither the code nor the address is ever put in an
// error. RTM code: it imports nothing from the Monvelo or web domains.
import type { EmailSender } from "../messaging/resend.ts";

/** DELIVERY: goods come to the recipient; PICKUP (B9): the recipient collects them at a counter. */
export type CodePurpose = "DELIVERY" | "PICKUP";

const COPY: Record<CodePurpose, { subject: string; line: string; footer: string }> = {
  DELIVERY: {
    subject: "Your Teafair delivery code",
    line: "Your Teafair order is on its way. When it arrives, check the goods, then read this code to the person delivering it.",
    footer: "Never share this code before the goods are in your shop, or with anyone who is not with you in person.",
  },
  PICKUP: {
    subject: "Your Teafair pickup code",
    line: "Your Teafair order is ready for collection. When you collect it, check the goods, then read this code to the person handing it over.",
    footer: "Never share this code before the goods are in your hands, or with anyone who is not with you in person.",
  },
};

/** The message for one code; exported for tests. */
export function tradeCodeEmail(to: string, code: string, idempotencyKey: string, purpose: CodePurpose = "DELIVERY") {
  if (!/^\d{6}$/.test(code)) throw new Error("a delivery code is six digits");
  const { subject, line, footer } = COPY[purpose] ?? COPY.DELIVERY;
  return {
    to,
    subject,
    text: `${line}\n\nYour code: ${code}\n\n${footer}\n`,
    html: `<p>${line}</p><p style="font-size:24px;letter-spacing:4px"><strong>${code}</strong></p><p>${footer}</p>`,
    // a retried send of the same code never emails twice
    idempotencyKey,
  };
}

export type TradeCodeSender = (to: string, code: string, codeId: string, purpose?: CodePurpose) => Promise<void>;

export function tradeCodeSender(send: EmailSender): TradeCodeSender {
  return (to, code, codeId, purpose) => send(tradeCodeEmail(to, code, `trade-code:${codeId}`, purpose ?? "DELIVERY"));
}
