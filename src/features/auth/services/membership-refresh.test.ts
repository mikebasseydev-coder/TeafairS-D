// B2 flake (2026-12-15): after an accepted invitation the session is
// refreshed until the token carries the new tenant, with bounded backoff,
// so a slow claims hook never leaves the person on "No access yet".
import { __setSupabaseForTest } from "@/shared/network/supabase";
import { setLogSink } from "@/shared/observability/log";
import { refreshUntilNewMembership } from "./auth-service";

function token(tenantIds: string[], active: string | null = tenantIds[0] ?? null): string {
  const enc = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
  return `${enc({ alg: "HS256" })}.${enc({ sub: "u1", app_metadata: { tenant_ids: tenantIds, active_tenant_id: active } })}.sig`;
}

type Reply = { data: { session: { access_token: string } | null }; error: { status: number; code?: string } | null };

function fakeAuth(before: string[], replies: Reply[]) {
  const calls = { refresh: 0 };
  __setSupabaseForTest({
    auth: {
      getSession: async () => ({ data: { session: { access_token: token(before, null) } } }),
      refreshSession: async () => {
        calls.refresh++;
        return replies[Math.min(calls.refresh - 1, replies.length - 1)];
      },
    },
  } as never);
  return calls;
}

const ok = (ids: string[]): Reply => ({ data: { session: { access_token: token(ids) } }, error: null });

afterEach(() => {
  __setSupabaseForTest(null);
  setLogSink(() => {});
});

describe("refreshUntilNewMembership", () => {
  it("one refresh when the hook is quick", async () => {
    const calls = fakeAuth([], [ok(["t1"])]);
    const waits: number[] = [];
    const r = await refreshUntilNewMembership([0, 400, 800], async (ms) => void waits.push(ms));
    expect(r).toMatchObject({ joined: true, attempts: 1 });
    expect(r.claims.activeTenantId).toBe("t1");
    expect(calls.refresh).toBe(1);
    expect(waits).toEqual([]);
  });

  it("retries a token without the tenant, and a failed refresh, then lands", async () => {
    const calls = fakeAuth([], [ok([]), { data: { session: null }, error: { status: 500, code: "unexpected_failure" } }, ok(["t1"])]);
    const waits: number[] = [];
    const r = await refreshUntilNewMembership([0, 400, 800, 1600], async (ms) => void waits.push(ms));
    expect(r).toMatchObject({ joined: true, attempts: 3 });
    expect(calls.refresh).toBe(3);
    expect(waits).toEqual([400, 800]);
  });

  it("a second tenant counts only when it is new", async () => {
    fakeAuth(["t1"], [ok(["t1"]), ok(["t1", "t2"])]);
    const r = await refreshUntilNewMembership([0, 10, 10], async () => {});
    expect(r).toMatchObject({ joined: true, attempts: 2 });
  });

  it("is bounded: gives up after the last wait with the last session", async () => {
    const calls = fakeAuth([], [ok([])]);
    const r = await refreshUntilNewMembership([0, 400, 800], async () => {});
    expect(r).toMatchObject({ joined: false, attempts: 3 });
    expect(r.session).not.toBeNull();
    expect(calls.refresh).toBe(3);
  });

  it("stops at once on a refresh token the server no longer knows", async () => {
    const calls = fakeAuth([], [{ data: { session: null }, error: { status: 400, code: "refresh_token_not_found" } }]);
    const r = await refreshUntilNewMembership([0, 400, 800], async () => {});
    expect(r).toMatchObject({ joined: false, attempts: 1, session: null });
    expect(calls.refresh).toBe(1);
  });
});
