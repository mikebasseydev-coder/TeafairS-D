import { initialsOf } from "@/shared/ui/Avatar";
import { accountFixture, inboxFixture } from "../fixtures";
import {
  expiryWords,
  filterItems,
  hasAccountScreen,
  nameRefusal,
  parseAccount,
  parseInbox,
  scopeWords,
  shopsNote,
  teamNote,
  whenWords,
} from "./account-reply";

const NOW = Date.parse("2026-12-05T13:00:00Z");

describe("the account reply (B6)", () => {
  it("parses each role's fixture", () => {
    for (const role of ["ZSM", "TM", "ASA"] as const) expect(parseAccount(accountFixture(role)).role).toBe(role);
  });
  it("refuses a role without an account screen and a negative count", () => {
    expect(() => parseAccount({ ...accountFixture(), role: "DSA" })).toThrow();
    expect(() => parseAccount({ ...accountFixture(), inbox: { unread: -1 } })).toThrow();
  });
  it("opens the Account screen for ZSM, TM and ASA only", () => {
    expect(["ZSM", "TM", "ASA", "ZSA", "DSA", "LOGISTICS_MANAGER", null].map(hasAccountScreen)).toEqual([true, true, true, false, false, false, false]);
  });
  it("words the scope by kind", () => {
    expect(scopeWords({ kind: "zones", labels: ["Lagos"], territories: 3 })).toBe("Lagos zone");
    expect(scopeWords({ kind: "zones", labels: ["Lagos", "Ogun", "Oyo"], territories: 9 })).toBe("Lagos, Ogun and Oyo zones");
    expect(scopeWords({ kind: "territory", labels: ["Ikeja"], territories: 1 })).toBe("Ikeja territory");
    expect(scopeWords({ kind: "area", labels: ["Allen, Ikeja"], territories: 1 })).toBe("Allen, Ikeja area");
    expect(scopeWords({ kind: "zones", labels: [], territories: 0 })).toBe("No zone assigned yet");
    expect(scopeWords({ kind: "territory", labels: ["Playwright territory"], territories: 1 })).toBe("Playwright territory");
  });
  it("words the strip's notes", () => {
    expect(shopsNote(accountFixture("TM"))).toBe("48 shops · 5 POS");
    expect(teamNote(accountFixture("ZSM"))).toBe("6 territories · 2 invited");
    expect(teamNote(accountFixture("TM"))).toBe("in your territory · 1 invited");
    expect(teamNote(accountFixture("ASA"))).toBe("report to you");
  });
});

describe("the inbox reply (B6)", () => {
  it("parses, and an unknown category falls back to other", () => {
    const raw = inboxFixture(NOW);
    const odd = { ...raw, items: [{ ...raw.items[0], category: "something-new" }] };
    expect(parseInbox(raw).items).toHaveLength(5);
    expect(parseInbox(odd).items[0].category).toBe("other");
  });
  it("refuses an item without an id", () => {
    const raw = inboxFixture(NOW);
    expect(() => parseInbox({ ...raw, items: [{ ...raw.items[0], id: "1" }] })).toThrow();
  });
  it("filters by category", () => {
    const items = inboxFixture(NOW).items;
    expect(filterItems(items, "all")).toHaveLength(5);
    expect(filterItems(items, "delivery").map((i) => i.reference)).toEqual(["TF-B3N8TZ", "TF-K7M2QX"]);
    expect(filterItems(items, "monvelo")).toHaveLength(1);
  });
  it("words time and a hold's deadline", () => {
    const at = (min: number) => new Date(NOW - min * 60_000).toISOString();
    expect(whenWords(at(0.5), NOW)).toBe("Just now");
    expect(whenWords(at(5), NOW)).toBe("5 min ago");
    expect(whenWords(at(180), NOW)).toBe("3 h ago");
    expect(whenWords(at(60 * 30), NOW)).toBe("Yesterday");
    expect(whenWords(at(60 * 24 * 4), NOW)).toBe("1 Dec");
    expect(expiryWords(new Date(NOW + 10 * 60_000).toISOString(), NOW)).toBe("Decide by 14:10");
    expect(expiryWords(new Date(NOW - 1).toISOString(), NOW)).toBeNull();
    expect(expiryWords(null, NOW)).toBeNull();
  });
});

describe("the display name", () => {
  it("is refused as the database would refuse it", () => {
    expect(nameRefusal("Ada Obi")).toBeNull();
    expect(nameRefusal("  A ")).toBe("A name is 2 to 80 characters.");
    expect(nameRefusal("Ada 0803")).toBe("A name has no digits or @.");
    expect(nameRefusal("ada@x.com")).toBe("A name has no digits or @.");
  });
  it("gives initials from the name, else the email", () => {
    expect(initialsOf("Ngozi Adeyemi")).toBe("NA");
    expect(initialsOf("Ngozi Ada Adeyemi")).toBe("NA");
    expect(initialsOf("Tunde")).toBe("T");
    expect(initialsOf("", "zsm@rtm.local")).toBe("Z");
    expect(initialsOf(null)).toBe("?");
  });
});
