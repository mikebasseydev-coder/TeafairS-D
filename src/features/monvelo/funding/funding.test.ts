import { __setSupabaseForTest } from "@/shared/network/supabase";
import { claimLeft, fundRefusalWords, isCheckoutUrl, parseCheckout, parseClaims } from "./funding-reply";
import { startFunding } from "./funding-service";

jest.mock("expo-crypto", () => {
  let i = 0;
  return { randomUUID: () => `00000000-0000-4000-8000-${String(++i).padStart(12, "0")}` };
});

const NOW = Date.parse("2026-12-04T12:00:00Z");
const claim = { financing_id: "0f1a0000-0000-4000-8000-000000000001", agent_id: "0a6e0000-0000-4000-8000-000000000001" };
const e = (code: string, message = code) => ({ code, http: 409, message, details: null, class: "conflict" as const, terminal: true });

describe("the agent's claims and funding (B5b)", () => {
  it("parses claims without any shop field", () => {
    const c = parseClaims({
      claims: [{ ...claim, agent_name: "Ade", reference: "MV-K7M2QXBA", brand: "Teafair", principal: 48000, supply_date: "2026-12-05", claim_expires_at: "2026-12-04T12:10:00Z", fundable: true, shop_name: "x" }],
    });
    expect(c.claims[0].principal).toBe("48000");
    expect(Object.keys(c.claims[0])).not.toContain("shop_name");
  });

  it("opens only a web page", () => {
    expect(isCheckoutUrl("https://checkout.paystack.com/abc")).toBe(true);
    expect(isCheckoutUrl("http://127.0.0.1:54399/checkout/abc")).toBe(true);
    expect(isCheckoutUrl("http://evil.example/abc")).toBe(false);
    expect(isCheckoutUrl("javascript:alert(1)")).toBe(false);
    expect(parseCheckout({ reference: "MV-K7M2QXBA-1", authorization_url: "intent://x" })).toBeNull();
  });

  it("counts the claim down and words the refusals", () => {
    expect(claimLeft(new Date(NOW + 12 * 60_000).toISOString(), NOW)).toBe("12 min left on your claim");
    expect(claimLeft(new Date(NOW + 30_000).toISOString(), NOW)).toBe("Under a minute left");
    expect(claimLeft(new Date(NOW - 1).toISOString(), NOW)).toBe("Claim ended");
    expect(fundRefusalWords(e("MONVELO_CHECKOUT_LOST"))).toMatch(/Tap Fund again/);
    expect(fundRefusalWords(e("NETWORK"))).toMatch(/never queued/);
    expect(fundRefusalWords(e("P0001", "this claim has expired"))).toBe("this claim has expired");
  });

  it("each tap is a new request with a fresh key (money is online only)", async () => {
    const keys: string[] = [];
    const invoke = jest.fn(async (_n: string, opts: { body: { idempotency_key: string } }) => {
      keys.push(opts.body.idempotency_key);
      return { data: { reference: "MV-K7M2QXBA-1", authorization_url: "https://checkout.paystack.com/abc" }, error: null };
    });
    __setSupabaseForTest({ functions: { invoke } } as never);
    const a = await startFunding(claim);
    const b = await startFunding(claim);
    expect(a.ok && b.ok).toBe(true);
    expect(keys[0]).not.toBe(keys[1]);
    __setSupabaseForTest(null);
  });
});
