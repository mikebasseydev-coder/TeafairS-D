// B8b — the shop owner's trade delivery code goes by email (as A6 §23.6 does
// for Monvelo). The database draws the code and names the owner's verified
// sign-in address; this module only words and sends it. The copy is fixed
// text plus the code: no shop, depot, amount or tenant is named, and nothing a
// user typed is rendered. Neither the code nor the address is ever put in an
// error. RTM code: it imports nothing from the Monvelo or web domains.
import type { EmailSender } from "../messaging/resend.ts";

const SUBJECT = "Your Teafair delivery code";
const LINE =
  "Your Teafair order is on its way. When it arrives, check the goods, then read this code to the person delivering it.";
const FOOTER = "Never share this code before the goods are in your shop, or with anyone who is not with you in person.";

/** The message for one code; exported for tests. */
export function tradeCodeEmail(to: string, code: string, idempotencyKey: string) {
  if (!/^\d{6}$/.test(code)) throw new Error("a delivery code is six digits");
  return {
    to,
    subject: SUBJECT,
    text: `${LINE}\n\nYour code: ${code}\n\n${FOOTER}\n`,
    html: `<p>${LINE}</p><p style="font-size:24px;letter-spacing:4px"><strong>${code}</strong></p><p>${FOOTER}</p>`,
    // a retried send of the same code never emails twice
    idempotencyKey,
  };
}

export type TradeCodeSender = (to: string, code: string, codeId: string) => Promise<void>;

export function tradeCodeSender(send: EmailSender): TradeCodeSender {
  return (to, code, codeId) => send(tradeCodeEmail(to, code, `trade-code:${codeId}`));
}
