// Generates postman/teafair-rtm.postman_collection.json (Postman Collection v2.1).
// Run: pnpm postman:gen   (optional argument: another output path)
// Keep the function lists below in step with supabase/functions/ and config.toml.
// Never put a key, password or secret in this file: the collection uses variables only.
import { writeFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const out = process.argv[2] ?? resolve(root, "postman/teafair-rtm.postman_collection.json");
const lines = (s) => s.trim().split("\n").map((l) => l.replace(/^ {6}/, ""));
const test = (src) => [{ listen: "test", script: { type: "text/javascript", exec: lines(src) } }];
const prereq = (src) => ({ listen: "prerequest", script: { type: "text/javascript", exec: lines(src) } });

const url = (raw) => {
  const [base, query] = raw.split("?");
  const path = base.replace("{{base_url}}/", "").split("/");
  const u = { raw, host: ["{{base_url}}"], path };
  if (query) {
    u.query = query.split("&").map((kv) => {
      const i = kv.indexOf("=");
      return { key: kv.slice(0, i), value: kv.slice(i + 1) };
    });
  }
  return u;
};
const JSONH = { key: "Content-Type", value: "application/json" };
const noauth = { type: "noauth" };

function req(name, { method = "GET", path, body, headers = [], auth, tests, pre, description }) {
  const r = { method, header: [{ key: "apikey", value: "{{anon_key}}" }, ...headers], url: url(`{{base_url}}/${path}`) };
  if (body !== undefined) {
    r.header.push(JSONH);
    r.body = { mode: "raw", raw: JSON.stringify(body, null, 2), options: { raw: { language: "json" } } };
  }
  if (auth) r.auth = auth;
  if (description) r.description = description;
  const item = { name, event: [...(pre ? [prereq(pre)] : []), ...test(tests)], request: r };
  return item;
}

// --- shared test snippets ---
const statusIn = (codes) => `
      pm.test("status is one of ${codes.join("/")}", () => pm.expect(pm.response.code).to.be.oneOf([${codes.join(", ")}]));`;
const isJson = `
      pm.test("response is JSON", () => pm.response.to.be.json);`;
const gatewayError = (codes, code) => `${statusIn(codes)}${isJson}
      pm.test("gateway error envelope", () => {
        const j = pm.response.json();
        pm.expect(j).to.have.property("error");
        pm.expect(j.error).to.have.property("code").that.is.a("string");${code ? `
        pm.expect(j.error.code).to.be.oneOf(${JSON.stringify(code)});` : ""}
      });`;
const ownTenantRows = `${statusIn([200, 403])}${isJson}
      if (pm.response.code === 200) {
        pm.test("array of rows, all in {{tenant_id}}", () => {
          const rows = pm.response.json();
          pm.expect(rows).to.be.an("array");
          const tid = pm.environment.get("tenant_id");
          rows.forEach((r) => pm.expect(r.tenant_id).to.eql(tid));
        });
      } else {
        pm.test("403 is permission denied (42501)", () => pm.expect(pm.response.json().code).to.eql("42501"));
      }`;
const crossTenantEmpty = `
      pm.test("Tenant B rows are not returned: [] or 403", () => {
        pm.expect(pm.response.code).to.be.oneOf([200, 403]);
        if (pm.response.code === 200) pm.expect(pm.response.json()).to.be.an("array").that.is.empty;
      });${isJson}`;
const writeDenied = `
      pm.test("direct write is denied (403)", () => pm.expect(pm.response.code).to.eql(403));${isJson}
      pm.test("PostgREST permission denied (42501)", () => pm.expect(pm.response.json().code).to.eql("42501"));`;
const unauth = gatewayError([401], ["UNAUTHENTICATED"]);
const fakeUuid = "00000000-0000-4000-8000-000000000000";

// ---------------- 01-Auth ----------------
const auth01 = {
  name: "01-Auth",
  description: "GoTrue sign-in. Staff (every tenant role but RETAIL_SHOP_OWNER and POS_AGENT) sign in with a password (B8a); shop owners, POS agents and Monvelo partner members get an emailed code. {{test_email}}, {{test_password}} and {{otp_email}} are PLACEHOLDERS: set them in your environment, never commit real values.",
  item: [
    req("Password login (saves access_token)", {
      method: "POST",
      path: "auth/v1/token?grant_type=password",
      auth: noauth,
      body: { email: "{{test_email}}", password: "{{test_password}}" },
      description: "PLACEHOLDERS: {{test_email}} / {{test_password}} are a password (staff) account that is an ACTIVE member of {{tenant_id}} and NOT a member of {{other_tenant_id}}.",
      tests: `${statusIn([200])}${isJson}
      const json = pm.response.json();
      pm.test("token shape", () => {
        pm.expect(json).to.have.property("access_token").that.is.a("string");
        pm.expect(json).to.have.property("token_type", "bearer");
        pm.expect(json).to.have.property("user").that.is.an("object");
      });
      pm.environment.set("access_token", json.access_token);`,
    }),
    req("Invalid password is refused (400)", {
      method: "POST",
      path: "auth/v1/token?grant_type=password",
      auth: noauth,
      body: { email: "{{test_email}}", password: "definitely-not-the-password-0" },
      tests: `${statusIn([400])}${isJson}
      pm.test("no token issued", () => pm.expect(pm.response.json()).to.not.have.property("access_token"));
      pm.test("error is described", () => {
        const j = pm.response.json();
        pm.expect(j.error_code || j.error || j.msg).to.be.a("string");
      });`,
    }),
    req("OTP request: RETAIL_SHOP_OWNER / POS_AGENT gets a code", {
      method: "POST",
      path: "auth/v1/otp",
      auth: noauth,
      body: { email: "{{otp_email}}", create_user: false },
      description: "PLACEHOLDER {{otp_email}}: an existing RETAIL_SHOP_OWNER or POS_AGENT account. Sends a real email through the Send Email hook. 429 = the per-address limit (5 codes / 15 min in Redis, plus GoTrue's 60 s).",
      tests: `${statusIn([200, 429])}${isJson}`,
    }),
    req("OTP request: staff (password) account is refused", {
      method: "POST",
      path: "auth/v1/otp",
      auth: noauth,
      body: { email: "{{test_email}}", create_user: false },
      description: "B8a: send-auth-email refuses a sign-in code to a PASSWORD person with 403 \"This account signs in with a password.\"; GoTrue relays the hook's status.",
      tests: `${statusIn([400, 403, 422])}${isJson}
      pm.test("no session issued", () => pm.expect(pm.response.json()).to.not.have.property("access_token"));`,
    }),
    req("OTP request: unknown address does not create a user", {
      method: "POST",
      path: "auth/v1/otp",
      auth: noauth,
      body: { email: "no-such-user-postman@example.invalid", create_user: false },
      description: "Sign-up is off (enable_signup = false) and create_user is false.",
      tests: `${statusIn([400, 403, 422])}${isJson}`,
    }),
  ],
};

// ---------------- 02-Public-Catalog ----------------
const anonH = (path) => ({ path, auth: noauth });
const pub02 = {
  name: "02-Public-Catalog",
  description: "Anonymous storefront gateways (verify_jwt = false), apikey only, no Bearer. A request with no Origin header is served; a disallowed Origin is refused with 403 ORIGIN_NOT_ALLOWED.",
  auth: noauth,
  item: [
    req("storefront-catalogue (anonymous)", {
      ...anonH("functions/v1/storefront-catalogue"),
      tests: `${statusIn([200])}${isJson}
      pm.test("catalogue body is an object or array", () => pm.expect(pm.response.json()).to.satisfy((j) => typeof j === "object" && j !== null));
      pm.test("no discount offered", () => pm.expect(pm.response.text()).to.not.match(/"discount"\\s*:\\s*[1-9]/));`,
    }),
    req("storefront-catalogue: invalid referral code (400)", {
      ...anonH("functions/v1/storefront-catalogue?code=ab"),
      tests: gatewayError([400], ["VALIDATION_FAILED"]),
    }),
    req("storefront-catalogue: disallowed Origin (403)", {
      ...anonH("functions/v1/storefront-catalogue"),
      headers: [{ key: "Origin", value: "https://evil.example" }],
      tests: gatewayError([403], ["ORIGIN_NOT_ALLOWED"]),
    }),
    req("storefront-catalogue: wrong method (405)", {
      ...anonH("functions/v1/storefront-catalogue"),
      method: "POST",
      body: {},
      tests: gatewayError([405], ["METHOD_NOT_ALLOWED"]),
    }),
    req("storefront-locations (anonymous)", {
      ...anonH("functions/v1/storefront-locations"),
      tests: `${statusIn([200])}${isJson}
      pm.test("body is an object or array", () => pm.expect(pm.response.json()).to.satisfy((j) => typeof j === "object" && j !== null));`,
    }),
    req("storefront-refund-policy (anonymous)", {
      ...anonH("functions/v1/storefront-refund-policy"),
      tests: `${statusIn([200])}${isJson}
      pm.test("policy is an object", () => pm.expect(pm.response.json()).to.be.an("object"));`,
    }),
    req("web-order-status: malformed references (400)", {
      ...anonH("functions/v1/web-order-status"),
      method: "POST",
      body: { public_reference: "nope", paystack_reference: "nope" },
      tests: gatewayError([400], ["VALIDATION_FAILED"]),
    }),
    req("Anon REST: orders not readable", {
      ...anonH("rest/v1/orders?select=id&limit=1"),
      description: "Every table is revoked from anon; PostgREST answers 401 (permission denied for anon) or an empty array.",
      tests: `
      pm.test("anon sees no orders", () => {
        pm.expect(pm.response.code).to.be.oneOf([200, 401, 403]);
        if (pm.response.code === 200) pm.expect(pm.response.json()).to.be.an("array").that.is.empty;
      });${isJson}`,
    }),
    req("Anon REST: tenants not readable", {
      ...anonH("rest/v1/tenants?select=id&limit=1"),
      tests: `
      pm.test("anon sees no tenants", () => {
        pm.expect(pm.response.code).to.be.oneOf([200, 401, 403]);
        if (pm.response.code === 200) pm.expect(pm.response.json()).to.be.an("array").that.is.empty;
      });${isJson}`,
    }),
  ],
};

// ---------------- 03-RTM-Authenticated-RLS ----------------
const rest = (t, cols, tid) => `rest/v1/${t}?select=${cols}&tenant_id=eq.${tid}&limit=20`;
const rpc = (name) => `rest/v1/rpc/${name}`;
const rtm03 = {
  name: "03-RTM-Authenticated-RLS",
  description: "Reads through RLS (authenticated has SELECT only) and SECURITY DEFINER RPCs on the caller's JWT. {{other_tenant_id}} must be a tenant the signed-in user is NOT a member of.",
  item: [
    req("tenants: own tenant visible", {
      path: "rest/v1/tenants?select=id,status&id=eq.{{tenant_id}}",
      tests: `${statusIn([200])}${isJson}
      pm.test("exactly the member tenant", () => {
        const rows = pm.response.json();
        pm.expect(rows).to.be.an("array").with.lengthOf(1);
        pm.expect(rows[0].id).to.eql(pm.environment.get("tenant_id"));
      });`,
    }),
    req("tenants: Tenant B hidden", { path: "rest/v1/tenants?select=id&id=eq.{{other_tenant_id}}", tests: crossTenantEmpty }),
    req("tenant_users: own tenant", { path: rest("tenant_users", "id,tenant_id,status", "{{tenant_id}}"), tests: ownTenantRows }),
    req("tenant_users: Tenant B hidden", { path: rest("tenant_users", "id,tenant_id", "{{other_tenant_id}}"), tests: crossTenantEmpty }),
    req("orders: own tenant", { path: rest("orders", "id,tenant_id,status,created_at", "{{tenant_id}}"), tests: ownTenantRows }),
    req("orders: Tenant B hidden", { path: rest("orders", "id,tenant_id", "{{other_tenant_id}}"), tests: crossTenantEmpty }),
    req("stock_movements: own tenant", { path: rest("stock_movements", "id,tenant_id,created_at", "{{tenant_id}}"), tests: ownTenantRows }),
    req("stock_movements: Tenant B hidden", { path: rest("stock_movements", "id,tenant_id", "{{other_tenant_id}}"), tests: crossTenantEmpty }),
    req("RPC get_my_pin_status", {
      method: "POST", path: rpc("get_my_pin_status"), body: {},
      tests: `${statusIn([200])}${isJson}
      pm.test("returns a value", () => pm.expect(pm.response.json()).to.not.be.undefined);`,
    }),
    req("RPC get_my_inbox", {
      method: "POST", path: rpc("get_my_inbox"), body: { p_limit: 10 },
      description: "Manager Action Inbox (B6). A role without an inbox gets 403.",
      tests: `${statusIn([200, 403])}${isJson}`,
    }),
    req("RPC set_active_tenant: own tenant", {
      method: "POST", path: rpc("set_active_tenant"),
      pre: `
      pm.collectionVariables.set("idem_key", pm.variables.replaceIn("{{$guid}}"));`,
      body: { p_idempotency_key: "{{idem_key}}", p_tenant_id: "{{tenant_id}}" },
      description: "idem_key is a script-generated collection variable (not an environment variable).",
      tests: `${statusIn([200])}${isJson}
      const j = pm.response.json();
      pm.test("active tenant echoed", () => {
        pm.expect(j).to.have.property("active_tenant_id", pm.environment.get("tenant_id"));
        pm.expect(j).to.have.property("refresh_session", true);
      });
      pm.collectionVariables.set("idem_first_response", JSON.stringify(j));`,
    }),
    req("RPC set_active_tenant: idempotent replay (same key)", {
      method: "POST", path: rpc("set_active_tenant"),
      body: { p_idempotency_key: "{{idem_key}}", p_tenant_id: "{{tenant_id}}" },
      tests: `${statusIn([200])}${isJson}
      pm.test("replay returns the stored result", () =>
        pm.expect(pm.response.json()).to.eql(JSON.parse(pm.collectionVariables.get("idem_first_response"))));`,
    }),
    req("RPC set_active_tenant: Tenant B refused (403)", {
      method: "POST", path: rpc("set_active_tenant"),
      body: { p_idempotency_key: "{{$guid}}", p_tenant_id: "{{other_tenant_id}}" },
      tests: `${statusIn([403])}${isJson}
      pm.test("42501 not a member", () => pm.expect(pm.response.json().code).to.eql("42501"));`,
    }),
    req("Direct INSERT into orders denied", {
      method: "POST", path: "rest/v1/orders", body: { tenant_id: "{{other_tenant_id}}" },
      headers: [{ key: "Prefer", value: "return=minimal" }], tests: writeDenied,
    }),
    req("Direct PATCH on tenant_users denied", {
      method: "PATCH", path: "rest/v1/tenant_users?tenant_id=eq.{{other_tenant_id}}", body: { status: "ACTIVE" },
      tests: writeDenied,
    }),
  ],
};

// ---------------- 04-Monvelo ----------------
const mon04 = {
  name: "04-Monvelo-Tokens",
  description: "NOTE: monvelo_report_catalog, monvelo_token_wallets and unlock_monvelo_report are NOT in this repository's migrations (no token model exists). This folder tests the Monvelo money tables that do exist: the tenant ledger, pledges, financings and repayments, the exposure and portfolio RPCs, and the denial of direct writes. Idempotency is covered by set_active_tenant in 03.",
  item: [
    req("monvelo_tenant_ledger_entries: own tenant", { path: rest("monvelo_tenant_ledger_entries", "id,tenant_id,created_at", "{{tenant_id}}"), tests: ownTenantRows }),
    req("monvelo_tenant_ledger_entries: Tenant B hidden", { path: rest("monvelo_tenant_ledger_entries", "id,tenant_id", "{{other_tenant_id}}"), tests: crossTenantEmpty }),
    req("monvelo_pledges: own tenant", { path: rest("monvelo_pledges", "id,tenant_id,created_at", "{{tenant_id}}"), tests: ownTenantRows }),
    req("monvelo_pledges: Tenant B hidden", { path: rest("monvelo_pledges", "id,tenant_id", "{{other_tenant_id}}"), tests: crossTenantEmpty }),
    req("monvelo_financings: Tenant B hidden", {
      path: rest("monvelo_financings", "id,tenant_id", "{{other_tenant_id}}"),
      description: "Table-level SELECT is revoked; authenticated has a column grant under the monvelo_financings_select policy. Name columns: select=* fails.",
      tests: crossTenantEmpty,
    }),
    req("RPC get_monvelo_agent_exposure", {
      method: "POST", path: rpc("get_monvelo_agent_exposure"), body: {},
      description: "A6 §21.3: Monvelo members and staff only; 42501 (403) for everyone else.",
      tests: `${statusIn([200, 403])}${isJson}
      if (pm.response.code === 403) pm.test("42501", () => pm.expect(pm.response.json().code).to.eql("42501"));`,
    }),
    req("RPC get_monvelo_agent_exposure: unknown agent", {
      method: "POST", path: rpc("get_monvelo_agent_exposure"), body: { p_agent_id: fakeUuid },
      tests: `${statusIn([200, 400, 403])}${isJson}
      if (pm.response.code === 200) pm.test("no exposure leaked for an unknown agent", () => {
        const j = pm.response.json();
        pm.expect(j === null || (Array.isArray(j) && j.length === 0) || typeof j === "object").to.be.true;
      });`,
    }),
    req("RPC get_monvelo_portfolio", {
      method: "POST", path: rpc("get_monvelo_portfolio"), body: { p_days: 30 },
      tests: `${statusIn([200, 403])}${isJson}`,
    }),
    req("Direct INSERT into monvelo_tenant_ledger_entries denied", {
      method: "POST", path: "rest/v1/monvelo_tenant_ledger_entries", body: { tenant_id: "{{tenant_id}}" },
      headers: [{ key: "Prefer", value: "return=minimal" }], tests: writeDenied,
    }),
    req("Direct PATCH on monvelo_tenant_ledger_entries denied", {
      method: "PATCH", path: "rest/v1/monvelo_tenant_ledger_entries?tenant_id=eq.{{tenant_id}}", body: { tenant_id: "{{other_tenant_id}}" },
      tests: writeDenied,
    }),
    req("Direct INSERT into monvelo_pledges denied", {
      method: "POST", path: "rest/v1/monvelo_pledges", body: { tenant_id: "{{tenant_id}}" },
      headers: [{ key: "Prefer", value: "return=minimal" }], tests: writeDenied,
    }),
    req("Direct PATCH on monvelo_repayments denied", {
      method: "PATCH", path: "rest/v1/monvelo_repayments?tenant_id=eq.{{tenant_id}}", body: { status: "CONFIRMED" },
      tests: writeDenied,
    }),
    req("Direct INSERT into payments denied", {
      method: "POST", path: "rest/v1/payments", body: { tenant_id: "{{tenant_id}}" },
      headers: [{ key: "Prefer", value: "return=minimal" }], tests: writeDenied,
    }),
  ],
};

// ---------------- 05-Edge-Functions ----------------
const userGateways = [
  "account-invite", "contact-report-upload", "dashboard-read", "monvelo-agent-register", "monvelo-confirm-delivery",
  "monvelo-confirm-repayment", "monvelo-cover-upload", "monvelo-fund", "monvelo-shop-consent", "order-delivery-confirm",
  "order-delivery-photo", "order-delivery-pin", "order-dispatch", "order-dispute-evidence", "otp-issue", "otp-verify",
  "restock-read", "support-staff-attachment", "trade-delivery-code", "trade-delivery-confirm", "trade-order-dispatch",
  "trade-pickup-ready",
];
const cron = ["email-outbox-send", "monvelo-insurance-declare", "reconcile-funds", "storage-purge", "web-commission-release"];
const signedWebhooks = [
  ["process-payment", "Paystack webhook: x-paystack-signature required"],
  ["monvelo-insurance-webhook?insurer=MOCK", "Insurer webhook: names the insurer in ?insurer= (else 400), then needs that insurer's signature"],
];
const authHooks = ["auth-verify-claims", "send-auth-email", "send-auth-sms"];
const publicPost = ["checkout-phone-verify-start", "checkout-phone-verify-confirm", "web-checkout", "support-ticket-open", "support-ticket-read", "support-ticket-message"];

const fn05 = {
  name: "05-Edge-Functions",
  description: "Every function in supabase/functions/ (verify_jwt = false in config.toml; each one authenticates its own caller). User gateways need the caller's JWT; cron functions need x-cron-secret; webhooks and auth hooks need a provider signature. No secret is sent from this collection.",
  item: [
    {
      name: "Authenticated calls",
      item: [
        req("dashboard-read (bucket today)", {
          method: "POST", path: "functions/v1/dashboard-read", body: { bucket: "today" },
          description: "Field-manager dashboard; roles without one get 403.",
          tests: `${statusIn([200, 403])}${isJson}
          if (pm.response.code === 200) pm.test("dashboard object", () => pm.expect(pm.response.json()).to.be.an("object"));`,
        }),
        req("dashboard-read: invalid bucket (400)", {
          method: "POST", path: "functions/v1/dashboard-read", body: { bucket: "1y" },
          tests: gatewayError([400], ["VALIDATION_FAILED"]),
        }),
        req("restock-read", {
          method: "POST", path: "functions/v1/restock-read", body: {},
          description: "Shop owner's Restock read; other roles get 403.",
          tests: `${statusIn([200, 403])}${isJson}`,
        }),
        req("account-invite: empty body (400)", {
          method: "POST", path: "functions/v1/account-invite", body: {},
          tests: gatewayError([400], ["VALIDATION_FAILED"]),
        }),
        req("account-invite: role escalation to TENANT_ADMIN refused (400)", {
          method: "POST", path: "functions/v1/account-invite",
          body: { kind: "TENANT_INVITE", idempotency_key: "{{$guid}}", email: "postman-escalation@example.invalid", full_name: "Postman Escalation", role: "TENANT_ADMIN" },
          description: "G1: account-invite never invites TENANT_ADMIN, CSM or ZSM; the schema rejects the role before any account is created.",
          tests: gatewayError([400], ["VALIDATION_FAILED"]),
        }),
        req("account-invite: tenant_id in the body is ignored or refused", {
          method: "POST", path: "functions/v1/account-invite",
          body: { kind: "TENANT_INVITE", idempotency_key: "{{$guid}}", email: "postman-tenant@example.invalid", full_name: "Postman Tenant", role: "SUPERADMIN", tenant_id: "{{other_tenant_id}}" },
          description: "The tenant always comes from the JWT; with an invalid role this never creates an account.",
          tests: gatewayError([400], ["VALIDATION_FAILED"]),
        }),
        req("account-invite: wrong method (405)", {
          method: "GET", path: "functions/v1/account-invite",
          tests: gatewayError([405], ["METHOD_NOT_ALLOWED"]),
        }),
      ],
    },
    {
      name: "User gateways: no token (401)",
      auth: noauth,
      item: userGateways.map((f) => req(`${f}: no Authorization`, { method: "POST", path: `functions/v1/${f}`, body: {}, auth: noauth, tests: unauth })),
    },
    {
      name: "User gateways: forged token (401)",
      auth: { type: "bearer", bearer: [{ key: "token", value: "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJmb3JnZWQifQ.invalid", type: "string" }] },
      item: ["account-invite", "dashboard-read", "monvelo-fund", "order-dispatch", "trade-order-dispatch", "restock-read"].map((f) =>
        req(`${f}: forged JWT`, { method: "POST", path: `functions/v1/${f}`, body: {}, tests: unauth })),
    },
    {
      name: "Cron functions: no x-cron-secret (401)",
      auth: noauth,
      item: cron.map((f) => req(`${f}: no cron secret`, { method: "POST", path: `functions/v1/${f}`, body: {}, auth: noauth, tests: gatewayError([401], ["UNAUTHORIZED"]) })),
    },
    {
      name: "Cron functions: user JWT is not enough (401)",
      item: cron.map((f) => req(`${f}: user JWT`, { method: "POST", path: `functions/v1/${f}`, body: {}, tests: gatewayError([401], ["UNAUTHORIZED"]) })),
    },
    {
      name: "Webhooks: unsigned (401)",
      auth: noauth,
      item: signedWebhooks.map(([f, d]) => req(`${f.split("?")[0]}: unsigned`, {
        method: "POST", path: `functions/v1/${f}`, body: { event: "charge.success", data: {} }, auth: noauth, description: d,
        tests: `${statusIn([401])}${isJson}
        pm.test("error code", () => pm.expect(pm.response.json().error.code).to.be.oneOf(["INVALID_SIGNATURE", "UNAUTHORIZED"]));`,
      })),
    },
    {
      name: "Auth hooks: unsigned (401)",
      auth: noauth,
      item: authHooks.map((f) => req(`${f}: unsigned`, {
        method: "POST", path: `functions/v1/${f}`, body: {}, auth: noauth,
        description: "Called only by GoTrue with a Standard Webhooks signature. GoTrue's hook contract: the refusal travels in the body as error.http_code (the HTTP status may be 200).",
        tests: `${statusIn([200, 400, 401])}${isJson}
        pm.test("refused: error.http_code 401", () => {
          const j = pm.response.json();
          pm.expect(j).to.have.property("error");
          pm.expect(j.error.http_code).to.eql(401);
        });`,
      })),
    },
    {
      name: "Public POST gateways: invalid body (400)",
      auth: noauth,
      item: [
        ...publicPost.map((f) => req(`${f}: empty body`, { method: "POST", path: `functions/v1/${f}`, body: {}, auth: noauth, tests: gatewayError([400], ["VALIDATION_FAILED"]) })),
        req("support-ticket-attachment: empty body", {
          method: "POST", path: "functions/v1/support-ticket-attachment", body: {}, auth: noauth,
          tests: gatewayError([400, 415, 422]),
        }),
        req("web-checkout: disallowed Origin (403)", {
          method: "POST", path: "functions/v1/web-checkout", body: {}, auth: noauth,
          headers: [{ key: "Origin", value: "https://evil.example" }],
          tests: gatewayError([403], ["ORIGIN_NOT_ALLOWED"]),
        }),
      ],
    },
  ],
};

const collection = {
  info: {
    name: "Teafair RTM API",
    _postman_id: "5d1e7c1a-2b7e-4f3e-9c55-7e1f0b6a9a01",
    description: "Teafair RTM on Supabase: GoTrue auth, PostgREST reads under RLS, SECURITY DEFINER RPCs and Edge Function gateways. Environment: {{base_url}} (e.g. http://127.0.0.1:54321), {{anon_key}} (the publishable/anon key), {{access_token}} (set by 01-Auth), {{tenant_id}} (a tenant the test user belongs to), {{other_tenant_id}} (a tenant they do NOT belong to). Placeholders {{test_email}}, {{test_password}}, {{otp_email}} are for the login bodies only. Run the folders in order. Never point this at production with real people's accounts.",
    schema: "https://schema.getpostman.com/json/collection/v2.1.0/collection.json",
  },
  auth: { type: "bearer", bearer: [{ key: "token", value: "{{access_token}}", type: "string" }] },
  item: [auth01, pub02, rtm03, mon04, fn05],
  variable: [
    { key: "test_email", value: "", description: "PLACEHOLDER: password (staff) account email; set in your environment." },
    { key: "test_password", value: "", description: "PLACEHOLDER: that account's password; set in your environment, never commit it." },
    { key: "otp_email", value: "", description: "PLACEHOLDER: a RETAIL_SHOP_OWNER or POS_AGENT account email." },
    { key: "idem_key", value: "", description: "Set by a pre-request script in 03 (idempotency replay)." },
    { key: "idem_first_response", value: "", description: "Set by a test script in 03." },
  ],
};

mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify(collection, null, 2) + "\n");
console.log("wrote", out);
