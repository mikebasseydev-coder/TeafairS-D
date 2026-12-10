import { networkError, fromPostgrest } from "@/shared/network/errors";
import { parseCheckout, verdict, type MonveloCheckout } from "./checkout-reply";
import { checkoutState } from "./MonveloCheckoutPanel";

const OK: MonveloCheckout = parseCheckout({
  available: true,
  reason: null,
  supply_date: "2026-12-08",
  cutoff_at: "2026-12-07T14:00:00+00:00",
  brands: [
    { brand: "Purerigin", blocked: null, limit: "200000.00", exposure: "0.00", remaining: "200000.00" },
    { brand: "Sunbloom", blocked: "no approved Monvelo terms", limit: 200000, exposure: 0, remaining: 200000 },
  ],
});

describe("Monvelo at checkout (B7)", () => {
  it("is available when every brand of the cart has terms", () => {
    const v = verdict(OK, { Purerigin: 111000 });
    expect(v.state).toBe("available");
    expect(v.needsApproval).toBe(false);
    expect(v.rows[0]).toMatchObject({ brand: "Purerigin", amount: 111000, remaining: 200000, overRoom: false });
  });

  it("is all or nothing: one brand without terms makes the order ineligible", () => {
    expect(verdict(OK, { Purerigin: 48000, Sunbloom: 9500 })).toMatchObject({ state: "unavailable", reason: "Sunbloom: no approved Monvelo terms" });
    expect(verdict(OK, { "Gold Harvest": 8200 })).toMatchObject({ state: "unavailable", reason: "Gold Harvest has no approved Monvelo terms" });
  });

  it("above the room is not a refusal: the TM approves", () => {
    const v = verdict(OK, { Purerigin: 250000 });
    expect(v.state).toBe("available");
    expect(v.needsApproval).toBe(true);
  });

  it("carries the shop's own reason when the gates fail", () => {
    const off = parseCheckout({ ...OK, available: false, reason: "the shop has no owner account, so it cannot use Monvelo", brands: [] });
    expect(verdict(off, { Purerigin: 1 })).toMatchObject({ state: "unavailable", reason: "the shop has no owner account, so it cannot use Monvelo" });
  });

  describe("onboarding on demand (2026-12-08)", () => {
    const AREAS = [
      { id: "00000000-0000-4000-8000-0000000000a1", name: "Ola" },
      { id: "00000000-0000-4000-8000-0000000000a2", name: "Xenon" },
    ];
    const ob = (area_id: string | null, mode: "OWNER_CONSENT" | "OWNER_CODE" = "OWNER_CONSENT") => ({
      mode,
      consent_version: "MV-SHARE-2026-10",
      area_id,
      areas: AREAS,
    });

    it("an older reply without onboarding still parses", () => {
      expect(OK.onboarding).toBeNull();
    });

    it("a shop not yet onboarded is no longer refused: Monvelo is chosen, the consent comes first", () => {
      const c = parseCheckout({ ...OK, onboarding: ob(AREAS[0].id, "OWNER_CODE") });
      const v = verdict(c, { Purerigin: 111000 });
      expect(v.state).toBe("onboard");
      expect(v.onboarding?.mode).toBe("OWNER_CODE");
      expect(v.rows[0]).toMatchObject({ brand: "Purerigin", remaining: 200000 });
      expect(checkoutState({ view: c, error: null, loading: false, offline: false }, { Purerigin: 1 }).s.state).toBe("onboard");
    });

    it("with several areas, the area is the step's first question, not a reason", () => {
      const c = parseCheckout({ ...OK, available: false, reason: "choose the shop's Monvelo area", brands: [], onboarding: ob(null) });
      expect(verdict(c, { Purerigin: 1 })).toMatchObject({ state: "onboard", reason: null, rows: [], onboarding: { area_id: null } });
    });

    it("the day's gates never hide the consent step; their reason rides along (Redmi, 2026-12-09)", () => {
      for (const reason of ["today's Monvelo order cutoff has passed", "the next supply date is not a supply day for this area"]) {
        const c = parseCheckout({ ...OK, available: false, reason, brands: [], onboarding: ob(AREAS[0].id) });
        const v = verdict(c, { Purerigin: 1 });
        expect(v).toMatchObject({ state: "onboard", reason, onboarding: { mode: "OWNER_CONSENT" } });
        expect(checkoutState({ view: c, error: null, loading: false, offline: false }, { Purerigin: 1 }).s.state).toBe("onboard");
      }
    });

    it("a brand without terms rides along too; after the consent it is what refuses", () => {
      const noTerms = parseCheckout({ ...OK, onboarding: ob(AREAS[0].id) });
      expect(verdict(noTerms, { Sunbloom: 9500 })).toMatchObject({ state: "onboard", reason: "Sunbloom: no approved Monvelo terms" });
      expect(verdict({ ...noTerms, onboarding: null }, { Sunbloom: 9500 }).state).toBe("unavailable");
    });

    it("consent on file, only the cutoff stops it: the reason says so (Redmi, 2026-12-10)", () => {
      const late = parseCheckout({ ...OK, available: false, reason: "today's Monvelo order cutoff has passed", brands: [], enrolled: true });
      expect(verdict(late, { Purerigin: 1 })).toMatchObject({
        state: "unavailable",
        reason: "today's Monvelo order cutoff has passed (consent on file)",
        onboarding: null,
      });
      // an available enrolled shop says nothing extra; an older reply is not enrolled
      expect(verdict(parseCheckout({ ...OK, enrolled: true }), { Purerigin: 1 })).toMatchObject({ state: "available", reason: null });
      expect(OK.enrolled).toBe(false);
    });

    it("no onboarding in the reply (Monvelo off, no owner) is a plain refusal", () => {
      const shut = parseCheckout({ ...OK, available: false, reason: "Monvelo is not switched on for this tenant", brands: [] });
      expect(verdict(shut, { Purerigin: 1 })).toMatchObject({ state: "unavailable", onboarding: null });
    });
  });

  it("cannot be chosen offline or while checking; a role refusal says so", () => {
    const base = { view: null, error: null, loading: false, offline: false };
    expect(checkoutState({ ...base, offline: true, error: networkError("offline") }, {}).s.state).toBe("unknown");
    expect(checkoutState({ ...base, loading: true }, {}).s.state).toBe("checking");
    expect(checkoutState({ ...base, error: fromPostgrest({ code: "42501", message: "forbidden" }, 403) }, {}).s).toMatchObject({ state: "unavailable" });
  });
});
