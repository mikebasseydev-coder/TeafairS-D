import { runResets } from "../storage/reset-registry";
import { __setRealtimeClientForTest, closeAllRealtime, openRealtimeCount, sameTenant, subscribe, type RealtimeChange } from "./realtime";

const TEAFAIR = "7eaf0000-0000-4000-8000-000000000001";
const SUREACH = "5eac0000-0000-4000-8000-000000000001";
const ROOM = "11111111-1111-4111-8111-111111111111";
const TICKET = "22222222-2222-4222-8222-222222222222";

type Handler = (p: { eventType: RealtimeChange["event"]; new: unknown; old: unknown }) => void;

/** A fake client: records each channel's name, filter and handler, and which were removed. */
function fake() {
  const channels: { name: string; table: string; filter: string; handler: Handler; removed: boolean }[] = [];
  const client = {
    channel(name: string) {
      const entry = { name, table: "", filter: "", handler: (() => {}) as Handler, removed: false };
      channels.push(entry);
      const ch = {
        on(_kind: string, opts: { table: string; filter: string }, handler: Handler) {
          entry.table = opts.table;
          entry.filter = opts.filter;
          entry.handler = handler;
          return ch;
        },
        subscribe() {
          return ch;
        },
        __entry: entry,
      };
      return ch;
    },
    removeChannel(ch: { __entry: { removed: boolean } }) {
      ch.__entry.removed = true;
      return Promise.resolve("ok");
    },
  };
  __setRealtimeClientForTest(() => client as never);
  return channels;
}

beforeEach(() => {
  closeAllRealtime();
});
afterAll(() => __setRealtimeClientForTest(null));

describe("realtime is tenant-scoped (B5b)", () => {
  it("filters a room by channel, everything else by the active tenant", () => {
    const channels = fake();
    subscribe({ table: "chat_messages", tenantId: TEAFAIR, filter: { column: "channel_id", value: ROOM }, onChange: () => {} });
    subscribe({ table: "chat_channels", tenantId: TEAFAIR, onChange: () => {} });
    subscribe({ table: "support_tickets", tenantId: TEAFAIR, onChange: () => {} });
    subscribe({ table: "support_messages", tenantId: TEAFAIR, filter: { column: "ticket_id", value: TICKET }, onChange: () => {} });
    expect(channels.map((c) => [c.table, c.filter])).toEqual([
      ["chat_messages", `channel_id=eq.${ROOM}`],
      ["chat_channels", `tenant_id=eq.${TEAFAIR}`],
      ["support_tickets", `tenant_id=eq.${TEAFAIR}`],
      ["support_messages", `ticket_id=eq.${TICKET}`],
    ]);
    expect(channels.every((c) => c.name.startsWith(`rt:${TEAFAIR}:`))).toBe(true);
  });

  it("drops any row of another tenant, or with no tenant, on the client", () => {
    const channels = fake();
    const heard: RealtimeChange[] = [];
    subscribe({ table: "chat_messages", tenantId: TEAFAIR, filter: { column: "channel_id", value: ROOM }, onChange: (c) => heard.push(c) });
    const h = channels[0].handler;
    h({ eventType: "INSERT", new: { id: "m1", tenant_id: SUREACH }, old: {} });
    h({ eventType: "INSERT", new: { id: "m2" }, old: {} });
    h({ eventType: "INSERT", new: { id: "m3", tenant_id: TEAFAIR }, old: {} });
    h({ eventType: "DELETE", new: {}, old: { id: "m4" } });
    expect(heard).toEqual([{ table: "chat_messages", event: "INSERT", id: "m3" }]);
    expect(sameTenant({ tenant_id: TEAFAIR }, TEAFAIR)).toBe(true);
    expect(sameTenant(null, TEAFAIR)).toBe(false);
  });

  it("refuses another tenant's filter, an unpublished table, a bad id and a missing tenant", () => {
    fake();
    expect(() => subscribe({ table: "chat_channels", tenantId: TEAFAIR, filter: { column: "tenant_id", value: SUREACH }, onChange: () => {} })).toThrow(/another tenant/);
    expect(() => subscribe({ table: "orders" as never, tenantId: TEAFAIR, onChange: () => {} })).toThrow(/not published/);
    expect(() => subscribe({ table: "chat_messages", tenantId: TEAFAIR, filter: { column: "channel_id", value: "1 or 1=1" }, onChange: () => {} })).toThrow();
    expect(() => subscribe({ table: "chat_messages", tenantId: TEAFAIR, filter: { column: "sender_id", value: ROOM }, onChange: () => {} })).toThrow();
    expect(() => subscribe({ table: "chat_channels", tenantId: "", onChange: () => {} })).toThrow(/active tenant/);
  });

  it("unsubscribes one", () => {
    const channels = fake();
    const off = subscribe({ table: "chat_channels", tenantId: TEAFAIR, onChange: () => {} });
    off();
    expect(channels[0].removed).toBe(true);
    expect(openRealtimeCount()).toBe(0);
  });
});

describe("the resets close realtime", () => {
  it("a tenant switch and a sign-out leave no channel open", async () => {
    const channels = fake();
    subscribe({ table: "chat_channels", tenantId: TEAFAIR, onChange: () => {} });
    subscribe({ table: "support_tickets", tenantId: TEAFAIR, onChange: () => {} });
    expect(openRealtimeCount(TEAFAIR)).toBe(2);
    await runResets("tenant");
    expect(openRealtimeCount()).toBe(0);
    expect(channels.every((c) => c.removed)).toBe(true);
    subscribe({ table: "chat_channels", tenantId: SUREACH, onChange: () => {} });
    await runResets("session");
    expect(openRealtimeCount()).toBe(0);
  });
});

describe("the Action Inbox's notifications (B6)", () => {
  const ME = "33333333-3333-4333-8333-333333333333";
  it("listens on the recipient and drops a row of another tenant or of no tenant", () => {
    const channels = fake();
    const heard: RealtimeChange[] = [];
    subscribe({ table: "notifications", tenantId: TEAFAIR, filter: { column: "user_id", value: ME }, onChange: (c) => heard.push(c) });
    expect(channels[0].filter).toBe(`user_id=eq.${ME}`);
    channels[0].handler({ eventType: "INSERT", new: { id: "n1", tenant_id: SUREACH, user_id: ME }, old: null });
    channels[0].handler({ eventType: "INSERT", new: { id: "n2", tenant_id: null, user_id: ME }, old: null });
    channels[0].handler({ eventType: "INSERT", new: { id: "n3", tenant_id: TEAFAIR, user_id: ME }, old: null });
    expect(heard.map((h) => h.id)).toEqual(["n3"]);
  });
  it("refuses a filter on a column it does not know", () => {
    fake();
    expect(() => subscribe({ table: "notifications", tenantId: TEAFAIR, filter: { column: "kind", value: ME }, onChange: () => {} })).toThrow();
  });
});
