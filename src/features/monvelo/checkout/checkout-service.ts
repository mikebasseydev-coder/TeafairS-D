// Monvelo at checkout (B7). The eligibility read is live (money and limits
// are never cached on the device, B4b). The request is queued behind the
// order it finances: it names that order by the order's own queue key, which
// the database resolves to the order once it is placed
// (request_monvelo_financing_for_order), so the request needs nothing from
// the order's reply and both can be typed with no signal. If the order is
// refused, the request waits behind it in Needs attention.
import { z } from "zod";
import type { Result } from "@/shared/network/errors";
import { gateway } from "@/shared/network/gateway";
import { newIdempotencyKey } from "@/shared/network/idempotency";
import { enqueue } from "@/shared/network/queue/engine";
import { registerQueueable } from "@/shared/network/queue/registry";
import { rpc } from "@/shared/network/rpc";
import { parseCheckout, type MonveloCheckout } from "./checkout-reply";

const RequestSchema = z.object({ p_order_key: z.string().uuid() });
registerQueueable({ kind: "rpc", operation: "request_monvelo_financing_for_order", schema: RequestSchema });

export async function readMonveloCheckout(shopId: string, areaId: string | null = null): Promise<Result<MonveloCheckout>> {
  const r = await rpc("get_monvelo_checkout", { p_shop_id: shopId, p_area_id: areaId ?? undefined });
  if (!r.ok) return r;
  try {
    return { ok: true, data: parseCheckout(r.data) };
  } catch {
    return { ok: false, error: { code: "BAD_REPLY", http: 0, message: "The reply could not be read.", details: null, class: "business", terminal: true } };
  }
}

/** Queues the Monvelo request behind the order whose queue key it names; returns its own key. */
export function queueMonveloRequest(orderKey: string, shopName: string): string {
  return enqueue(
    "request_monvelo_financing_for_order",
    { p_order_key: orderKey },
    { label: `Monvelo request for ${shopName}`, preview: "After its order", dependsOn: orderKey },
  );
}

// ── onboarding on demand (2026-12-08): online only, a fresh key per attempt ──

/** The owner's own consent, ticked in the app (the MV-SHARE wording the reply named). */
export async function consentForMyShop(shopId: string, areaId: string, version: string): Promise<Result<{ enrolled: boolean }>> {
  return rpc("consent_monvelo_for_my_shop", {
    p_idempotency_key: newIdempotencyKey(),
    p_shop_id: shopId,
    p_area_id: areaId,
    p_consent_version: version,
  }) as Promise<Result<{ enrolled: boolean }>>;
}

export type ConsentCodeSent = { challenge_id: string; expires_at: string; destination: string };

/** A field rep asks for the owner's consent code; it goes to the owner's verified email, never to the rep. */
export async function sendOwnerConsentCode(shopId: string, areaId: string): Promise<Result<ConsentCodeSent>> {
  return gateway<"monvelo-shop-consent", ConsentCodeSent>("monvelo-shop-consent", {
    idempotency_key: newIdempotencyKey(),
    action: "start",
    shop_id: shopId,
    area_id: areaId,
  });
}

/** The code the owner read out enrols the shop. */
export async function enrolWithOwnerCode(challengeId: string, code: string): Promise<Result<{ enrolled: boolean }>> {
  return gateway<"monvelo-shop-consent", { enrolled: boolean }>("monvelo-shop-consent", {
    idempotency_key: newIdempotencyKey(),
    action: "enrol",
    challenge_id: challengeId,
    code,
  });
}
