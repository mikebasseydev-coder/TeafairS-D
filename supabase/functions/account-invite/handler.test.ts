import { assertEquals } from "jsr:@std/assert@1";
import type { Rpc } from "../_shared/core/db.ts";
import { GatewayError } from "../_shared/core/errors.ts";
import type { AccountOutcome } from "../_shared/auth/accounts.ts";
import { createAccountInviteHandler } from "./handler.ts";

const KEY = "b0000000-0000-4000-8000-000000000001";
const INVITE_KEY = "c0000000-0000-4000-8000-000000000002";
const TERR = "d0000000-0000-4000-8000-000000000003";
const BOSS = "d0000000-0000-4000-8000-000000000004";
const TENANT = "e0000000-0000-4000-8000-000000000001";

function setup(opts: { needed?: boolean; begin?: () => never; outcome?: AccountOutcome | "fail" } = {}) {
  const calls: Array<[string, Record<string, unknown>]> = [];
  const created: Array<[string, string | null]> = [];
  const rpc: Rpc = <T>(fn: string, args: Record<string, unknown>) => {
    calls.push([fn, args]);
    if (fn === "begin_account_invite") {
      if (opts.begin) opts.begin();
      return Promise.resolve({ request_id: "r1", account_needed: opts.needed ?? true, invite_key: INVITE_KEY } as T);
    }
    return Promise.resolve({ tenant_user_id: "tu1", status: "INVITED" } as T);
  };
  const handler = createAccountInviteHandler({
    verifyToken: () => Promise.resolve({ sub: "u7", role: "authenticated", app_metadata: { active_tenant_id: TENANT } }),
    rpcFor: () => rpc,
    createAccount: (email, name) => {
      created.push([email, name]);
      if (opts.outcome === "fail") {
        return Promise.reject(new GatewayError(503, "ACCOUNT_CREATION_FAILED", "The account could not be created. Please try again."));
      }
      return Promise.resolve(opts.outcome ?? "created");
    },
  });
  return { handler, calls, created };
}

const post = (handler: (r: Request) => Promise<Response>, body: unknown) =>
  handler(new Request("http://x", { method: "POST", body: JSON.stringify(body), headers: { Authorization: "Bearer tok" } }));

const invite = {
  kind: "TENANT_INVITE",
  idempotency_key: KEY,
  email: "  New.Person@Example.com ",
  full_name: "Ngozi Eze",
  role: "DSA",
  territory_id: TERR,
  reports_to_id: BOSS,
};

Deno.test("a first-time invitee: begin, then the account, then the invite on the derived key", async () => {
  const { handler, calls, created } = setup();
  const res = await post(handler, invite);
  assertEquals(res.status, 200);
  const body = await res.json();
  assertEquals(body, { tenant_user_id: "tu1", status: "INVITED", account_created: true });
  assertEquals(JSON.stringify(body).includes("example.com"), false);
  assertEquals(created, [["new.person@example.com", "Ngozi Eze"]]);
  assertEquals(calls, [
    ["begin_account_invite", {
      p_idempotency_key: KEY,
      p_contact: "new.person@example.com",
      p_kind: "TENANT_INVITE",
      p_role: "DSA",
      p_territory_id: TERR,
      p_area_id: null,
      p_dsa_member_id: null,
    }],
    ["invite_tenant_user", {
      p_idempotency_key: INVITE_KEY,
      p_contact: "new.person@example.com",
      p_role: "DSA",
      p_territory_id: TERR,
      p_reports_to_id: BOSS,
      p_area_id: null,
    }],
  ]);
});

Deno.test("an existing account: no account is created", async () => {
  const { handler, created, calls } = setup({ needed: false });
  const res = await post(handler, invite);
  assertEquals([(await res.json()).account_created, created.length, calls.length], [false, 0, 2]);
});

Deno.test("a refusal in begin creates nothing and invites no one", async () => {
  const { handler, created, calls } = setup({
    begin: () => {
      throw new GatewayError(403, "FORBIDDEN", "a ZSM creates accounts for field and depot staff only");
    },
  });
  const res = await post(handler, invite);
  assertEquals([res.status, created.length, calls.length], [403, 0, 1]);
});

Deno.test("the rate limit is a 429 and creates nothing", async () => {
  const { handler, created } = setup({
    begin: () => {
      throw new GatewayError(429, "RATE_LIMITED", "you have created the most new accounts allowed for now; try again later");
    },
  });
  const res = await post(handler, invite);
  assertEquals([res.status, (await res.json()).error.code, created.length], [429, "RATE_LIMITED", 0]);
});

Deno.test("a retry after the account was made goes on to the invite", async () => {
  const { handler, calls } = setup({ outcome: "exists" });
  const res = await post(handler, invite);
  assertEquals([res.status, (await res.json()).account_created, calls.at(-1)?.[0]], [200, false, "invite_tenant_user"]);
});

Deno.test("a failed account creation stops before the invite", async () => {
  const { handler, calls } = setup({ outcome: "fail" });
  const res = await post(handler, invite);
  assertEquals([res.status, calls.length], [503, 1]);
});

Deno.test("the blocked roles never reach the database", async () => {
  for (const role of ["TENANT_ADMIN", "CLIENT_SERVICE_MANAGER", "ZSM", "PLATFORM_SUPER_ADMIN", "SUPER_ADMIN"]) {
    const { handler, calls, created } = setup();
    const res = await post(handler, { ...invite, role });
    assertEquals([role, res.status, calls.length, created.length], [role, 400, 0, 0]);
  }
});

Deno.test("a premise retailer: begin as PREMISE_RETAILER, then register_premise_retailer", async () => {
  const { handler, calls } = setup();
  const res = await post(handler, {
    kind: "PREMISE_RETAILER",
    idempotency_key: KEY,
    email: "kiosk@example.com",
    premise_name: "Corner Kiosk",
    premise_kind: "SHOP",
    address: "12 Ojodu Road, Lagos",
  });
  assertEquals(res.status, 200);
  assertEquals(calls.map(([fn, a]) => [fn, a.p_kind ?? a.p_premise_name, a.p_idempotency_key]), [
    ["begin_account_invite", "PREMISE_RETAILER", KEY],
    ["register_premise_retailer", "Corner Kiosk", INVITE_KEY],
  ]);
});

Deno.test("a tenant id in the body is stripped, and a bad email is a 400", async () => {
  const { handler, calls } = setup();
  const res = await post(handler, { ...invite, email: "not-an-email", tenant_id: TENANT });
  assertEquals([res.status, calls.length], [400, 0]);
});
