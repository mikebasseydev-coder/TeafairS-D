import { assertEquals } from "jsr:@std/assert@1";
import { hookResultCode } from "../_shared/auth/hook.ts";
import { createAuthHookHandler, signInMethods } from "./handler.ts";

const event = {
  user_id: "20000000-0000-0000-0000-000000000003",
  claims: { sub: "20000000-0000-0000-0000-000000000003", role: "authenticated", app_metadata: { provider: "email" } },
  authentication_method: "password",
};
const tenantClaims = {
  tenant_ids: ["10000000-0000-0000-0000-000000000001"],
  active_tenant_id: "10000000-0000-0000-0000-000000000001",
  tenant_role: "DSA",
  platform_role: null,
};
const post = (body: unknown) => new Request("http://x", { method: "POST", body: JSON.stringify(body) });

Deno.test("an unsigned or forged hook call is refused", async () => {
  const handler = createAuthHookHandler({
    verifyHook: () => {
      throw new Error("bad signature");
    },
    claimsFor: () => Promise.resolve(tenantClaims),
  });
  const res = await handler(post(event));
  assertEquals(await hookResultCode(res), 401);
});

Deno.test("tenant claims are merged into app_metadata, keeping every existing claim", async () => {
  const seen: string[] = [];
  const handler = createAuthHookHandler({
    verifyHook: (payload) => JSON.parse(payload),
    claimsFor: (id) => {
      seen.push(id);
      return Promise.resolve(tenantClaims);
    },
  });
  const res = await handler(post(event));
  assertEquals(res.status, 200);
  assertEquals(seen, [event.user_id]);
  assertEquals(await res.json(), {
    claims: { ...event.claims, app_metadata: { provider: "email", ...tenantClaims } },
  });
});

Deno.test("a signed payload of the wrong shape is 400", async () => {
  const handler = createAuthHookHandler({
    verifyHook: () => ({ nope: true }),
    claimsFor: () => Promise.resolve(tenantClaims),
  });
  assertEquals(await hookResultCode(await handler(post({}))), 400);
});

Deno.test("a database failure fails the sign-in closed, in the hook error shape", async () => {
  const handler = createAuthHookHandler({
    verifyHook: (payload) => JSON.parse(payload),
    claimsFor: () => Promise.reject(new Error("db down")),
  });
  const res = await handler(post(event));
  assertEquals(await hookResultCode(res), 500);
  assertEquals((await res.json()).error.http_code, 500);
});

// B8a (2026-12-11): the session's sign-in methods reach access_token_claims
Deno.test("the amr methods go to the claims function (a refresh keeps the session's first method)", async () => {
  const seen: string[][] = [];
  const handler = createAuthHookHandler({
    verifyHook: (payload) => JSON.parse(payload),
    claimsFor: (_id, methods) => {
      seen.push(methods);
      return Promise.resolve(tenantClaims);
    },
  });
  await handler(post({ ...event, claims: { ...event.claims, amr: [{ method: "otp", timestamp: 1 }] }, authentication_method: "token_refresh" }));
  await handler(post({ ...event, claims: { ...event.claims, amr: [{ method: "password", timestamp: 1 }] } }));
  assertEquals(seen, [["otp"], ["password"]]);
});

Deno.test("without amr, this mint's method is used; a bare refresh or nothing sends an empty list (stripped for staff)", async () => {
  assertEquals(signInMethods({}, "password"), ["password"]);
  assertEquals(signInMethods({}, "token_refresh"), []);
  assertEquals(signInMethods({}, null), []);
  assertEquals(signInMethods({ amr: ["recovery", "recovery"] }), ["recovery"]);
  assertEquals(signInMethods({ amr: [{ method: "" }, { nope: 1 }] }, undefined), []);
});

Deno.test("a stripped reply (password_setup_required) is passed through as given", async () => {
  const stripped = { tenant_ids: [], active_tenant_id: null, tenant_role: null, platform_role: null, password_setup_required: true };
  const handler = createAuthHookHandler({
    verifyHook: (payload) => JSON.parse(payload),
    claimsFor: () => Promise.resolve(stripped),
  });
  const res = await handler(post({ ...event, claims: { ...event.claims, amr: [{ method: "otp", timestamp: 1 }] } }));
  assertEquals((await res.json()).claims.app_metadata, { provider: "email", ...stripped });
});
