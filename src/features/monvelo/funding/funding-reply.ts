// The agent's claims read (B5b, get_monvelo_agent_claims): the financings an
// agent the caller belongs to holds a live claim on. The brand and the
// reference, never the shop or its owner (A6 §16.2.2 keeps the tenant from
// the lender; this keeps the shop's contact from the agent until delivery).
import { z } from "zod";
import type { AppError } from "@/shared/network/errors";

const money = z.union([z.string(), z.number()]).transform((v) => String(v));

const Claim = z.object({
  financing_id: z.string().uuid(),
  agent_id: z.string().uuid(),
  agent_name: z.string(),
  reference: z.string(),
  brand: z.string(),
  principal: money,
  supply_date: z.string(),
  claim_expires_at: z.string(),
  fundable: z.boolean(),
});
export type AgentClaim = z.infer<typeof Claim>;

const Claims = z.object({ claims: z.array(Claim) });
export type AgentClaims = z.infer<typeof Claims>;

export function parseClaims(raw: unknown): AgentClaims {
  return Claims.parse(raw);
}

/** monvelo-fund's reply: where the agent pays by bank transfer. */
const CheckoutReply = z.object({ reference: z.string(), authorization_url: z.string(), access_code: z.string().optional() });
export type Checkout = z.infer<typeof CheckoutReply>;

export function parseCheckout(raw: unknown): Checkout | null {
  const r = CheckoutReply.safeParse(raw);
  return r.success && isCheckoutUrl(r.data.authorization_url) ? r.data : null;
}

/** Only a web page is opened: https, or http on a local test stack. */
export function isCheckoutUrl(url: string): boolean {
  try {
    const u = new URL(url);
    if (u.protocol === "https:") return true;
    return u.protocol === "http:" && ["127.0.0.1", "localhost", "10.0.2.2", "host.docker.internal"].includes(u.hostname);
  } catch {
    return false;
  }
}

/** Minutes left on the claim, in words. */
export function claimLeft(expiresAt: string, now: number): string {
  const s = Math.floor((Date.parse(expiresAt) - now) / 1000);
  if (s <= 0) return "Claim ended";
  if (s < 60) return "Under a minute left";
  return `${Math.ceil(s / 60)} min left on your claim`;
}

/** A refusal in words: a lost checkout starts again; offline says money needs a connection. */
export function fundRefusalWords(e: AppError): string {
  if (e.code === "NETWORK") return "No connection. Funding is never queued: try again when this phone is back online.";
  if (e.code === "MONVELO_CHECKOUT_LOST") return "That payment page was lost. Tap Fund again to start a new one.";
  if (e.code === "PAYSTACK_UNAVAILABLE") return "Paystack is not answering. Try again in a minute.";
  return e.message;
}
