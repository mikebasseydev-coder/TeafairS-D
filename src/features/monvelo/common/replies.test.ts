import { FIELD_FIXTURE, PORTFOLIO_TENANT_FIXTURE } from "../dashboards/fixtures";
import { decisionWords, openPipeline, parseDecisions, parseField, parseOversight, parsePortfolio } from "./replies";

describe("Monvelo replies", () => {
  it("keeps only recruit counts: no partner name or code is held", () => {
    const v = parseField({
      ...FIELD_FIXTURE,
      my_recruits: [
        { agent_id: "a", business_name: "Mama Ngozi POS", partner_code: "MP-ABCDEFGH", partner_kind: "LIQUIDITY_PARTNER", status: "ACTIVE" },
        { agent_id: "b", business_name: "Kola Cash", partner_code: "MP-HGFEDCBA", partner_kind: "LIQUIDITY_PARTNER", status: "PENDING" },
      ],
    });
    expect(v.my_recruits).toEqual({ total: 2, active: 1, pending: 1 });
    expect(JSON.stringify(v)).not.toMatch(/Mama|Kola|MP-/);
  });

  it("a malformed slice fails alone", () => {
    const v = parsePortfolio({ ...PORTFOLIO_TENANT_FIXTURE, overdue: { count: "x" } });
    expect(v.overdue).toBeNull();
    expect(v.exposure?.total).toBe(PORTFOLIO_TENANT_FIXTURE.exposure.total);
    expect(parseOversight(null).field_agents).toBeNull();
  });

  it("the pipeline keeps open statuses, in order", () => {
    const rows = openPipeline([
      { status: "REPAID_LATE", count: 1, principal: "1.00" },
      { status: "FUNDED", count: 2, principal: "2.00" },
      { status: "REQUESTED", count: 3, principal: "3.00" },
    ]);
    expect(rows.map((r) => r.status)).toEqual(["REQUESTED", "FUNDED"]);
  });
});

describe("get_monvelo_pending_decisions (B6)", () => {
  it("parses a count and words it per kind", () => {
    expect(decisionWords(parseDecisions({ kind: "approvals", to_decide: 2, watching: 0 }))).toEqual({ label: "Approvals", note: "Credit requests waiting" });
    expect(decisionWords(parseDecisions({ kind: "holds", to_decide: 0, watching: 0 }))).toEqual({ label: "Holds to decide", note: "Nothing held" });
    expect(decisionWords(parseDecisions({ kind: "holds", to_decide: 1, watching: 2 }))).toEqual({ label: "Holds to decide", note: "2 more you oversee" });
  });
  it("refuses a reply that names anything beyond counts as a bad shape", () => {
    expect(() => parseDecisions({ kind: "agents", to_decide: 1, watching: 0 })).toThrow();
    expect(() => parseDecisions({ kind: "holds", to_decide: -1, watching: 0 })).toThrow();
  });
});
