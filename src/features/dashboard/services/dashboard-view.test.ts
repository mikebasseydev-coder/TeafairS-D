import { activeCount, cells, lagosTick, pipelineStages, tileLayout, trend, waitingWords } from "./dashboard-view";

describe("tileLayout fills every Bento row", () => {
  it.each([
    [false, 2, 10],
    [false, 4, 12],
    [true, 2, 8],
    [true, 4, 12],
  ] as const)("readOnly=%s on %i columns: %i cells", (readOnly, columns, total) => {
    const sum = tileLayout(readOnly, columns).reduce((a, t) => a + cells(t.span), 0);
    expect(sum).toBe(total);
    expect(sum % columns).toBe(0);
  });

  it("seven tiles for a manager, no 'Waiting on you' when read-only", () => {
    expect(tileLayout(false, 2).map((t) => t.key)).toEqual(["sales", "pipeline", "dispatch", "waiting", "lowstock", "tickets", "team"]);
    expect(tileLayout(true, 2).some((t) => t.key === "waiting")).toBe(false);
  });
});

describe("view helpers", () => {
  it("cancelled and refunded share one stage", () => {
    const s = pipelineStages({ pending: 1, paid: 2, in_transit: 3, delivered: 4, cancelled: 5, refunded: 6 });
    expect(s.map((x) => x.count)).toEqual([1, 2, 3, 4, 11]);
  });

  it("Lagos ticks: hours today, weekdays over 7 days, dates over 30", () => {
    // 2026-12-02T23:00Z is midnight in Lagos on Thursday 3 December
    expect(lagosTick("2026-12-02T23:00:00Z", "today")).toBe("00");
    expect(lagosTick("2026-12-03T03:00:00Z", "today")).toBe("04");
    expect(lagosTick("2026-12-02T23:00:00Z", "7d")).toBe("Thu");
    expect(lagosTick("2026-12-02T23:00:00Z", "30d")).toBe("3 Dec");
  });

  it("the trend is running totals from zero", () => {
    const t = trend(
      {
        total: 30,
        orders: 2,
        previous_total: 5,
        previous_orders: 1,
        series: [
          { starts_at: "2026-12-02T23:00:00Z", total: 10, previous_total: 5 },
          { starts_at: "2026-12-03T03:00:00Z", total: 20, previous_total: 0 },
        ],
      },
      "today",
    );
    expect(t.current).toEqual([0, 10, 30]);
    expect(t.previous).toEqual([0, 5, 5]);
    expect(t.ticks).toEqual(["00", "04"]);
  });

  it("waiting words leave out empty kinds", () => {
    expect(waitingWords({ total: 3, items: [{ kind: "tickets_assigned", count: 2 }, { kind: "tickets_unassigned", count: 1 }] })).toBe(
      "2 tickets for you · 1 unassigned",
    );
    expect(waitingWords({ total: 0, items: [{ kind: "tickets_assigned", count: 0 }] })).toBe("Nothing waiting");
    expect(activeCount({ ASA: 2, ZSA: 1 })).toBe(3);
  });
});
