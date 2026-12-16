// G1 (user ruling 2026-12-16): invite a person who may have no Teafair
// account yet.
//
//   1. begin_account_invite on the inviter's JWT: live role and scope, the
//      roles never created here (TENANT_ADMIN, CLIENT_SERVICE_MANAGER, ZSM),
//      the per-inviter rate (TF003 -> 429), and whether an account is needed;
//   2. only then, if needed, the account (confirmed email, no password);
//   3. invite_tenant_user or register_premise_retailer on the inviter's JWT,
//      with the key step 1 derived, so a retry replays instead of inviting twice.
//
// The reply never carries the address.
import { z } from "../_shared/core/deps.ts";
import { userGateway, type UserGatewayDeps } from "../_shared/core/gateway.ts";
import { idempotencyKey } from "../_shared/core/validate.ts";
import type { CreateAccount } from "../_shared/auth/accounts.ts";

const email = z.string().trim().toLowerCase().max(254).regex(/^[^@\s]+@[^@\s]+\.[^@\s]+$/, "enter a valid email address");
const fullName = z.string().trim().min(2).max(80).regex(/^[^\d@]+$/, "a name has no digits or @").optional();
const optUuid = z.string().uuid().nullish();

const schema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("TENANT_INVITE"),
    idempotency_key: idempotencyKey,
    email,
    full_name: fullName,
    role: z.enum(["TM", "ASM", "DSM", "DSA", "ZSA", "ASA", "POS_AGENT", "STOCKIST", "LOGISTICS_MANAGER", "FINANCE_OFFICER"]),
    territory_id: optUuid,
    reports_to_id: optUuid,
    area_id: optUuid,
  }),
  z.object({
    kind: z.literal("PREMISE_RETAILER"),
    idempotency_key: idempotencyKey,
    email,
    full_name: fullName,
    premise_name: z.string().trim().min(2).max(120),
    premise_kind: z.enum(["SHOP", "MALL", "SCHOOL", "OFFICE", "MARKET", "HOSPITAL", "OTHER"]),
    address: z.string().trim().min(5).max(300),
    dsa_member_id: optUuid,
  }),
]);

type Begin = { request_id: string; account_needed: boolean; invite_key: string };

export type AccountInviteDeps = UserGatewayDeps & { createAccount: CreateAccount };

export function createAccountInviteHandler(deps: AccountInviteDeps): (req: Request) => Promise<Response> {
  return userGateway(schema, async ({ body, rpc }) => {
    const begin = await rpc<Begin>("begin_account_invite", {
      p_idempotency_key: body.idempotency_key,
      p_contact: body.email,
      p_kind: body.kind,
      p_role: body.kind === "TENANT_INVITE" ? body.role : null,
      p_territory_id: body.kind === "TENANT_INVITE" ? body.territory_id ?? null : null,
      p_area_id: body.kind === "TENANT_INVITE" ? body.area_id ?? null : null,
      p_dsa_member_id: body.kind === "PREMISE_RETAILER" ? body.dsa_member_id ?? null : null,
    });

    const account = begin.account_needed ? await deps.createAccount(body.email, body.full_name ?? null) : "exists";

    const result = body.kind === "TENANT_INVITE"
      ? await rpc<Record<string, unknown>>("invite_tenant_user", {
        p_idempotency_key: begin.invite_key,
        p_contact: body.email,
        p_role: body.role,
        p_territory_id: body.territory_id ?? null,
        p_reports_to_id: body.reports_to_id ?? null,
        p_area_id: body.area_id ?? null,
      })
      : await rpc<Record<string, unknown>>("register_premise_retailer", {
        p_idempotency_key: begin.invite_key,
        p_contact: body.email,
        p_premise_name: body.premise_name,
        p_premise_kind: body.premise_kind,
        p_address: body.address,
        p_dsa_member_id: body.dsa_member_id ?? null,
      });

    return { ...result, account_created: account === "created" };
  }, deps);
}
