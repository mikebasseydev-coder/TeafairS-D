// B8b — what trade-order-dispatch and trade-delivery-code do with a code the
// database drew: email it once to the owner's verified address, then answer
// with neither the code nor the address (only a masked hint). A replay carries
// no code (the database never stored it), so it sends nothing.
import { maskEmail } from "../messaging/mask-email.ts";
import type { TradeCodeSender } from "./code-email.ts";

export type IssuedCode = {
  order_id: string;
  reference: string;
  code_id: string;
  status?: string;
  replayed?: boolean;
  /** First call only; never stored, never returned to the caller. */
  code?: string;
  destination_email?: string;
};

export type CodeOutcome = {
  order_id: string;
  reference: string;
  /** False on a replay or a failed email: the stockist asks for a new code. */
  delivery_code_sent: boolean;
  destination?: string;
};

export async function sendIssuedCode(r: IssuedCode, send: TradeCodeSender): Promise<CodeOutcome> {
  const out: CodeOutcome = { order_id: r.order_id, reference: r.reference, delivery_code_sent: false };
  if (r.replayed || !r.code || !r.destination_email) return out;
  try {
    await send(r.destination_email, r.code, r.code_id);
  } catch {
    // no error object is logged: it could echo the address or the code
    return { ...out, destination: maskEmail(r.destination_email) };
  }
  return { ...out, delivery_code_sent: true, destination: maskEmail(r.destination_email) };
}
