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
    const off = parseCheckout({ ...OK, available: false, reason: "the shop is not enrolled in Monvelo", brands: [] });
    expect(verdict(off, { Purerigin: 1 })).toMatchObject({ state: "unavailable", reason: "the shop is not enrolled in Monvelo" });
  });

  it("cannot be chosen offline or while checking; a role refusal says so", () => {
    const base = { view: null, error: null, loading: false, offline: false };
    expect(checkoutState({ ...base, offline: true, error: networkError("offline") }, {}).s.state).toBe("unknown");
    expect(checkoutState({ ...base, loading: true }, {}).s.state).toBe("checking");
    expect(checkoutState({ ...base, error: fromPostgrest({ code: "42501", message: "forbidden" }, 403) }, {}).s).toMatchObject({ state: "unavailable" });
  });
});
