// The DSA's and DSM's premise retailer reads and writes (B9). Registering
// goes through the account-invite gateway (G1), which creates the retailer's
// account when they have none yet. Registering,
// pairing and unpairing are online only with a fresh key per try: each is
// checked against live memberships and coverage while the agent is with the
// retailer, and a refusal is corrected on the spot.
import type { Result } from "@/shared/network/errors";
import { newIdempotencyKey } from "@/shared/network/idempotency";
import { gateway } from "@/shared/network/gateway";
import { rpc } from "@/shared/network/rpc";
import { parseDsaWorkspace, type DsaWorkspace, type RegisterDraft } from "./dsa-reply";

const BAD_REPLY = { code: "BAD_REPLY", http: 0, message: "The reply could not be read.", details: null, class: "business", terminal: true } as const;

export async function readDsaWorkspace(): Promise<Result<DsaWorkspace>> {
  const r = await rpc("get_dsa_workspace", {});
  if (!r.ok) return r;
  try {
    return { ok: true, data: parseDsaWorkspace(r.data) };
  } catch {
    return { ok: false, error: { ...BAD_REPLY } };
  }
}

export function registerRetailer(d: RegisterDraft): Promise<Result<unknown>> {
  return gateway("account-invite", {
    kind: "PREMISE_RETAILER",
    idempotency_key: newIdempotencyKey(),
    email: d.contact.trim().toLowerCase(),
    premise_name: d.premiseName.trim(),
    premise_kind: d.kind ?? "OTHER",
    address: d.address.trim(),
    ...(d.dsaMemberId ? { dsa_member_id: d.dsaMemberId } : {}),
  });
}

export function pairShop(retailerMemberId: string, shopId: string): Promise<Result<unknown>> {
  return rpc("pair_retailer_shop", { p_idempotency_key: newIdempotencyKey(), p_retailer_member_id: retailerMemberId, p_shop_id: shopId });
}

export function unpairShop(pairingId: string, reason: string): Promise<Result<unknown>> {
  return rpc("unpair_retailer_shop", { p_idempotency_key: newIdempotencyKey(), p_pairing_id: pairingId, p_reason: reason.trim() });
}
