import { decodeClaims } from "@/features/auth";
import { decideAccess } from "./access";
import { pinPolicyRefusal } from "./pin-policy";

describe("pinPolicyRefusal mirrors the database rule", () => {
  it.each(["7777", "1234", "6543", "0123", "9876", "123", "12345", "12a4"])("refuses %s", (pin) => {
    expect(pinPolicyRefusal(pin)).not.toBeNull();
  });
  it.each(["2580", "1357", "1123", "9870", "0001"])("allows %s", (pin) => {
    expect(pinPolicyRefusal(pin)).toBeNull();
  });
  it("uses the database's own copy", () => {
    expect(pinPolicyRefusal("7777")).toBe("choose a PIN that is not one digit repeated");
    expect(pinPolicyRefusal("1234")).toBe("choose a PIN that is not a run of digits");
  });
});

describe("decideAccess (Spec B §9.3)", () => {
  const none = decodeClaims(null);
  const base = { signedIn: true, claims: none, invitationCount: 0, hasAgentMembership: false };
  it("signed out → sign-in", () => expect(decideAccess({ ...base, signedIn: false })).toBe("sign-in"));
  it("an active tenant → the PIN gate, even with invitations", () =>
    expect(decideAccess({ ...base, claims: { ...none, activeTenantId: "t" }, invitationCount: 2 })).toBe("pin"));
  it("no tenant but invitations → onboarding", () => expect(decideAccess({ ...base, invitationCount: 1 })).toBe("onboarding"));
  it("no tenant, no invitation, an agent membership → agent", () => expect(decideAccess({ ...base, hasAgentMembership: true })).toBe("agent"));
  it("only a platform role → TeafairWeb", () =>
    expect(decideAccess({ ...base, claims: { ...none, platformRole: "MONVELO_OPERATOR" } })).toBe("use-web"));
  it("nothing → no access yet", () => expect(decideAccess(base)).toBe("no-access"));
});

// Plan v3 B1: the platform super admin works only in TeafairWeb's admin site.
// From the real token shape: a platform role with no tenant membership never
// reaches an app shell (no PIN, no tabs), whatever its assurance level.
describe("decideAccess for the platform super admin (plan v3 B1)", () => {
  const enc = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const token = (meta: Record<string, unknown>, extra: Record<string, unknown> = {}) =>
    `${enc({ alg: "HS256" })}.${enc({ sub: "u-admin", exp: 4102444800, app_metadata: meta, ...extra })}.sig`;
  const facts = (accessToken: string) => ({
    signedIn: true,
    claims: decodeClaims(accessToken),
    invitationCount: 0,
    hasAgentMembership: false,
  });
  const adminMeta = { platform_role: "PLATFORM_SUPER_ADMIN", tenant_ids: [], active_tenant_id: null, tenant_role: null };

  it("a PLATFORM_SUPER_ADMIN with no tenant → TeafairWeb, not an app shell", () =>
    expect(decideAccess(facts(token(adminMeta, { aal: "aal2" })))).toBe("use-web"));
  it("the same at aal1: the app never offers an admin path", () =>
    expect(decideAccess(facts(token(adminMeta, { aal: "aal1" })))).toBe("use-web"));
  it("each platform role with no tenant → TeafairWeb", () => {
    for (const platform_role of ["PLATFORM_SUPER_ADMIN", "MONVELO_OPERATOR", "MONVELO_FINANCE"]) {
      expect(decideAccess(facts(token({ ...adminMeta, platform_role })))).toBe("use-web");
    }
  });
  it("an unknown platform role in the token → No access yet", () =>
    expect(decideAccess(facts(token({ ...adminMeta, platform_role: "SUPERADMIN" })))).toBe("no-access"));
  it("a token with no platform role and no tenant → No access yet", () =>
    expect(decideAccess(facts(token({ tenant_ids: [] })))).toBe("no-access"));
  it("a malformed token → No access yet, never TeafairWeb or a shell", () =>
    expect(decideAccess(facts("not-a-jwt"))).toBe("no-access"));
});
