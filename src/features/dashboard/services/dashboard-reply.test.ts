import { deltaPct, parseDashboard } from "./dashboard-reply";

const reply = () => ({
  generated_at: "2026-12-03T09:00:00Z",
  bucket: "today",
  role: "TM",
  read_only: false,
  scope: { kind: "territory", labels: ["Ikeja"] },
  cache: "hit",
  sales: { total: "3500.00", orders: 2, previous_total: "500.00", previous_orders: 1, series: [{ starts_at: "2026-12-02T23:00:00Z", total: "3500.00", previous_total: "500.00" }] },
  pipeline: { pending: 1, paid: 1, in_transit: 0, delivered: 1, cancelled: 1, refunded: 0 },
  awaiting_dispatch: { count: 1, overdue: 0 },
  low_stock: { count: 1, items: [{ warehouse: "IKEJA", sku_code: "DASH-TIGER", product_name: "Tiger", available: "5.000", carton_units: 12 }] },
  waiting_on_you: { total: 1, items: [{ kind: "tickets_assigned", count: 1 }] },
  tickets: { open: 1, in_progress: 1 },
  team: { active_by_role: { ASA: 2 }, invited: 0, field_reps: { total: 2, booking: 1 }, reps: [{ profile_id: "p4", full_name: "Ada", role: "ASA", orders: 2, booked: "1700.00" }] },
});

describe("parseDashboard (B4a, Q2)", () => {
  it("reads every slice, money as numbers", () => {
    const v = parseDashboard(reply())!;
    expect(v.sales?.total).toBe(3500);
    expect(v.team?.reps[0].booked).toBe(1700);
    expect(v.lowStock?.items[0].available).toBe(5);
    expect(v.cache).toBe("hit");
    expect(v.scope.labels).toEqual(["Ikeja"]);
  });

  it("a missing or broken slice fails only its own tile", () => {
    const r = reply() as Record<string, unknown>;
    delete r.tickets;
    r.pipeline = { pending: "lots" };
    const v = parseDashboard(r)!;
    expect(v.tickets).toBeNull();
    expect(v.pipeline).toBeNull();
    expect(v.sales).not.toBeNull();
    expect(v.team).not.toBeNull();
  });

  it("the read-only reply has no waiting_on_you, and that is not an error of the others", () => {
    const r = { ...reply(), role: "TENANT_ADMIN", read_only: true } as Record<string, unknown>;
    delete r.waiting_on_you;
    const v = parseDashboard(r)!;
    expect(v.readOnly).toBe(true);
    expect(v.waitingOnYou).toBeNull();
    expect(v.lowStock).not.toBeNull();
  });

  it("not a dashboard at all: null", () => {
    expect(parseDashboard(null)).toBeNull();
    expect(parseDashboard({ sales: {} })).toBeNull();
    expect(parseDashboard({ ...reply(), role: "NOT_A_ROLE" })).toBeNull();
  });

  it("an amount that is not a number fails its slice", () => {
    const r = reply();
    r.sales.total = "abc";
    expect(parseDashboard(r)!.sales).toBeNull();
  });

  it("deltaPct: whole percent, null with nothing before", () => {
    expect(deltaPct(3500, 500)).toBe(600);
    expect(deltaPct(90, 100)).toBe(-10);
    expect(deltaPct(10, 0)).toBeNull();
  });
});
