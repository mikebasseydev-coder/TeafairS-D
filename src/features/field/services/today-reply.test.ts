import { ASA_TODAY_FIXTURE, NO_ROUTE_FIXTURE, ZSA_TODAY_FIXTURE } from "../fixtures";
import { naira, readAgo } from "@/shared/format";
import { parseToday, scopeWords } from "./today-reply";

describe("parseToday (B4c)", () => {
  it("parses the ASA and ZSA replies whole", () => {
    const asa = parseToday(ASA_TODAY_FIXTURE);
    expect(asa.route).toEqual({ assigned: true, status: "IN_PROGRESS", stops: 9, visited: 4 });
    expect(asa.orders_today).toEqual({ count: 3, total: "142000.00" });
    expect(asa.shops_covered).toEqual({ count: 27, in: "territory" });
    expect(parseToday(ZSA_TODAY_FIXTURE).scope).toEqual({ kind: "zone", label: "Ekiti" });
  });

  it("no route today is an answer, not a missing slice", () => {
    expect(parseToday(NO_ROUTE_FIXTURE).route).toEqual({ assigned: false });
  });

  it("a malformed slice fails alone; its neighbours survive", () => {
    const v = parseToday({ ...ASA_TODAY_FIXTURE, orders_today: "broken", route: { assigned: true, status: "LOST", stops: 1, visited: 0 } });
    expect(v.orders_today).toBeNull();
    expect(v.route).toBeNull();
    expect(v.shops_covered).toEqual({ count: 27, in: "territory" });
  });

  it("keeps nothing the reply did not ask for (NDPA)", () => {
    const v = parseToday({ ...ASA_TODAY_FIXTURE, shops: [{ shop_name: "Mama", phone: "+2348000000000" }] });
    expect(JSON.stringify(v)).not.toMatch(/Mama|\+234/);
  });

  it("refuses a role that has no Today home", () => {
    expect(parseToday({ ...ASA_TODAY_FIXTURE, role: "TM" }).role).toBeNull();
  });

  it("is safe on nothing at all", () => {
    expect(Object.values(parseToday(null)).every((x) => x === null)).toBe(true);
  });
});

describe("words", () => {
  it("names the scope", () => {
    expect(scopeWords({ kind: "area", label: "Allen" })).toBe("Your area · Allen");
    expect(scopeWords({ kind: "zone", label: null })).toBe("Your zone");
    expect(scopeWords(null)).toBe("Your beat");
  });
  it("money and the read line", () => {
    expect(naira("1284600.00")).toBe("₦1,284,600");
    expect(readAgo(1_000, 3_000)).toBe("Read just now");
    expect(readAgo(0, 125_000)).toBe("Read 2 min ago");
  });
});
