import { checkDraft, hasPayout, masked, normaliseNgMobile, parsePayout } from "./payout-reply";

describe("Payout & verification (B8b Addition 2)", () => {
  it("is for every field and fulfilment persona, not shop owners or POS agents", () => {
    expect(["ASA", "DSA", "ZSA", "DSM", "TM", "ZSM", "STOCKIST"].every(hasPayout)).toBe(true);
    expect(["RETAIL_SHOP_OWNER", "POS_AGENT", "TENANT_ADMIN", "LOGISTICS_MANAGER", null].some(hasPayout)).toBe(false);
  });

  it("normalises a Nigerian mobile as the database does", () => {
    expect(normaliseNgMobile("0803 123 4567")).toBe("+2348031234567");
    expect(normaliseNgMobile("234-803-123-4567")).toBe("+2348031234567");
    expect(normaliseNgMobile("+2348031234567")).toBe("+2348031234567");
    expect(normaliseNgMobile("0603 123 4567")).toBeNull();
    expect(normaliseNgMobile("12345")).toBeNull();
  });

  it("the first save needs all four", () => {
    const r = checkDraft({ phone: "08031234567", bvn: "12345678901", bankCode: "", account: "0123456789" }, false);
    expect(r.ok).toBe(false);
    const ok = checkDraft({ phone: "08031234567", bvn: "12345678901", bankCode: "058", account: "0123456789" }, false);
    expect(ok).toEqual({ ok: true, args: { phone: "+2348031234567", bvn: "12345678901", bankCode: "058", account: "0123456789" } });
  });

  it("an update sends only what changed; a blank keeps what is on file", () => {
    expect(checkDraft({ phone: "", bvn: "", bankCode: "", account: "9876543210" }, true)).toEqual({
      ok: true,
      args: { phone: null, bvn: null, bankCode: null, account: "9876543210" },
    });
    expect(checkDraft({ phone: "", bvn: "", bankCode: "", account: "" }, true).ok).toBe(false);
  });

  it("names each wrong field", () => {
    const r = checkDraft({ phone: "123", bvn: "1234", bankCode: "12", account: "123" }, true);
    expect(r.ok ? [] : Object.keys(r.errors).sort()).toEqual(["account", "bankCode", "bvn", "phone"]);
  });

  it("the summary is masked; only last fours are shown", () => {
    const s = parsePayout({ on_file: true, phone: "+2348031234567", bvn_on_file: true, bvn_last4: "8901", bank_code: "058", account_last4: "6789", updated_at: null });
    expect([masked(s.bvn_last4), masked(s.account_last4), masked(null)]).toEqual(["•••• 8901", "•••• 6789", "Not on file"]);
  });
});
