import { __setSupabaseForTest } from "@/shared/network/supabase";
import { isOnlineOnly, queueableFor } from "@/shared/network/queue/registry";
import { codeState, isCode, parseQueue, refusalWords } from "./fulfilment-reply";
import { confirmDelivery, resendCode } from "./fulfilment-service";
import { queueFixture } from "../fixtures";

jest.mock("expo-crypto", () => {
  let i = 0;
  return { randomUUID: () => `00000000-0000-4000-8000-${String(++i).padStart(12, "0")}` };
});

const ORDER = "0b5b0000-0000-4000-8000-000000000003";
const NOW = Date.parse("2026-12-04T12:00:00Z");

describe("Deliveries reply (B5b)", () => {
  it("parses the read, money as text", () => {
    const q = parseQueue({ ...queueFixture(NOW), to_dispatch: [{ ...queueFixture(NOW).to_dispatch[0], total_amount: 12750 }] });
    expect(q.to_dispatch[0].total_amount).toBe("12750");
    expect(() => parseQueue({ to_dispatch: [], out_for_delivery: [{ order_id: "x" }], can_dispatch: true })).toThrow();
  });

  it("a code is four digits", () => {
    expect(isCode("4821")).toBe(true);
    expect(isCode("482")).toBe(false);
    expect(isCode("48a1")).toBe(false);
  });

  it("says where the code stands, and blocks a try while locked", () => {
    const base = { code_sent: true, locked_until: null, needs_zsm: false };
    expect(codeState(base, NOW)).toMatchObject({ words: "Buyer has the code", canConfirm: true });
    expect(codeState({ ...base, code_sent: false }, NOW)).toMatchObject({ words: "Code not sent yet", canConfirm: true });
    expect(codeState({ ...base, locked_until: new Date(NOW + 22 * 60_000).toISOString() }, NOW)).toMatchObject({ words: "Locked for 22 min after wrong codes", canConfirm: false });
    expect(codeState({ ...base, locked_until: new Date(NOW - 1000).toISOString() }, NOW).canConfirm).toBe(true);
    expect(codeState({ ...base, needs_zsm: true }, NOW)).toMatchObject({ canConfirm: false, tone: "danger" });
  });

  it("shows the gateway's own words; offline says codes are never queued", () => {
    const e = (code: string, message: string) => ({ code, http: 422, message, details: null, class: "business" as const, terminal: true });
    expect(refusalWords(e("WRONG_PIN", "That delivery code is not right."))).toBe("That delivery code is not right.");
    expect(refusalWords(e("NETWORK", "fetch failed"))).toMatch(/never queued/);
  });
});

describe("the write path (Spec B §8, user ruling 2026-12-04)", () => {
  it("queues dispatch only; the code, its resend and photos stay online only", () => {
    expect(queueableFor("order-dispatch")?.kind).toBe("gateway");
    for (const op of ["order-delivery-confirm", "order-delivery-pin", "order-delivery-photo", "monvelo-fund"]) expect(isOnlineOnly(op)).toBe(true);
  });

  it("a wrong code is a 422 with its words, and the next try is a new request with a new key", async () => {
    const bodies: { idempotency_key: string; pin?: string }[] = [];
    const invoke = jest.fn(async (_name: string, opts: { body: { idempotency_key: string; pin?: string } }) => {
      bodies.push(opts.body);
      if (bodies.length === 1) {
        const { FunctionsHttpError } = jest.requireActual("@supabase/supabase-js");
        const res = new Response(JSON.stringify({ error: { code: "WRONG_PIN", message: "That delivery code is not right." } }), { status: 422 });
        return { data: null, error: new FunctionsHttpError(res) };
      }
      return { data: { order_id: ORDER, status: "DELIVERED" }, error: null };
    });
    __setSupabaseForTest({ functions: { invoke } } as never);
    const first = await confirmDelivery(ORDER, "1111");
    expect(first.ok).toBe(false);
    if (!first.ok) expect(first.error.message).toBe("That delivery code is not right.");
    const second = await confirmDelivery(ORDER, "4821");
    expect(second.ok).toBe(true);
    expect(bodies[0].idempotency_key).not.toBe(bodies[1].idempotency_key);
    expect(bodies.map((b) => b.pin)).toEqual(["1111", "4821"]);
    await resendCode(ORDER);
    expect(new Set(bodies.map((b) => b.idempotency_key)).size).toBe(3);
    __setSupabaseForTest(null);
  });
});
