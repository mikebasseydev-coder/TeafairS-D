// Funding a claim (B5b). Money is online only (Spec B §8): each tap is a new
// request with a fresh key, never queued. The gateway starts a Paystack bank
// transfer and returns its payment page; the screen keeps that page in
// memory, so opening it again never starts a second funding.
import type { Result } from "@/shared/network/errors";
import { gateway } from "@/shared/network/gateway";
import { newIdempotencyKey } from "@/shared/network/idempotency";
import { rpc } from "@/shared/network/rpc";
import { parseCheckout, parseClaims, type AgentClaims, type Checkout } from "./funding-reply";

const badReply = { code: "BAD_REPLY", http: 0, message: "The reply could not be read.", details: null, class: "business", terminal: true } as const;

export async function readAgentClaims(): Promise<Result<AgentClaims>> {
  const r = await rpc("get_monvelo_agent_claims", {});
  if (!r.ok) return r;
  try {
    return { ok: true, data: parseClaims(r.data) };
  } catch {
    return { ok: false, error: { ...badReply } };
  }
}

export async function startFunding(claim: { financing_id: string; agent_id: string }): Promise<Result<Checkout>> {
  const r = await gateway("monvelo-fund", { idempotency_key: newIdempotencyKey(), financing_id: claim.financing_id, agent_id: claim.agent_id });
  if (!r.ok) return r;
  const c = parseCheckout(r.data);
  return c ? { ok: true, data: c } : { ok: false, error: { ...badReply } };
}
