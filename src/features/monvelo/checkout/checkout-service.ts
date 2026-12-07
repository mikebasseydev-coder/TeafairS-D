// Monvelo at checkout (B7). The eligibility read is live (money and limits
// are never cached on the device, B4b). The request is queued behind the
// order it finances: it names that order by the order's own queue key, which
// the database resolves to the order once it is placed
// (request_monvelo_financing_for_order), so the request needs nothing from
// the order's reply and both can be typed with no signal. If the order is
// refused, the request waits behind it in Needs attention.
import { z } from "zod";
import type { Result } from "@/shared/network/errors";
import { enqueue } from "@/shared/network/queue/engine";
import { registerQueueable } from "@/shared/network/queue/registry";
import { rpc } from "@/shared/network/rpc";
import { parseCheckout, type MonveloCheckout } from "./checkout-reply";

const RequestSchema = z.object({ p_order_key: z.string().uuid() });
registerQueueable({ kind: "rpc", operation: "request_monvelo_financing_for_order", schema: RequestSchema });

export async function readMonveloCheckout(shopId: string): Promise<Result<MonveloCheckout>> {
  const r = await rpc("get_monvelo_checkout", { p_shop_id: shopId });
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
