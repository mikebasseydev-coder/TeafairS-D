import { creditFor, isPickupCode, parsePickups, pickupRefusal, pickupState, totalAvailable, type ShopPickup } from "./pickup-reply";

const ORDER = "0d000000-0000-4000-8000-000000000001";
const SHOP = "5b000000-0000-4000-8000-000000000001";

const pickup = (over: Partial<Record<string, unknown>> = {}) => ({
  order_id: ORDER,
  reference: "TR-0D0000",
  shop_id: SHOP,
  shop_name: "Funke Akande Provisions",
  collector: "Amaka's Corner Kiosk",
  stage: "AWAITING_FULFILMENT",
  payment_cleared: true,
  units: "3.000",
  goods_value: 12000,
  handling_fee: "300.00",
  lines: [{ sku_code: "PURERIGIN-COCONUT-OIL-200ML", product_name: "PureRigin", size_label: "200ml", qty: "3.000" }],
  placed_at: "2026-12-14T09:00:00Z",
  ready_at: null,
  code_attempts_remaining: 5,
  code_locked_until: null,
  collected_at: null,
  credited: 0,
  ...over,
});

const reply = (pickups: unknown[] = [pickup()]) => ({
  handling_fee_per_unit: "100.00",
  paired: true,
  pickups,
  credits: [{ shop_id: SHOP, shop_name: "Funke Akande Provisions", stock_replacement: "12000.00", handling: "300.00", redeemed: "300.00", available: "12000.00" }],
  redeemable: [
    { order_id: ORDER, reference: "TR-0D0001", shop_id: SHOP, total_amount: 24000, credit_applied: 0, to_pay: 24000, placed_at: "2026-12-14T10:00:00Z" },
  ],
});

describe("the shop owner's pickups (B9)", () => {
  it("parses money as strings and units as numbers, with no phone", () => {
    const v = parsePickups(reply());
    expect(v.pickups[0].goods_value).toBe("12000");
    expect(v.pickups[0].units).toBe(3);
    expect(v.redeemable[0].to_pay).toBe("24000");
    expect(JSON.stringify(v)).not.toMatch(/\+?234\d{8}/);
  });

  it("refuses an unknown stage", () => {
    expect(() => parsePickups(reply([pickup({ stage: "LOST" })]))).toThrow();
  });

  it("hands nothing over before Finance clears; a paid order goes on the counter; then the code", () => {
    const at = (stage: string, over = {}) => pickupState(parsePickups(reply([pickup({ stage, ...over })])).pickups[0] as ShopPickup, 0);
    expect(at("AWAITING_FINANCE")).toMatchObject({ canReady: false, canConfirm: false, words: "Awaiting Finance" });
    expect(at("AWAITING_FULFILMENT")).toMatchObject({ canReady: true, canConfirm: false });
    expect(at("READY_FOR_PICKUP")).toMatchObject({ canReady: false, canConfirm: true });
    expect(at("READY_FOR_PICKUP", { code_locked_until: "2099-01-01T00:00:00Z" })).toMatchObject({ canConfirm: false, tone: "danger" });
    expect(at("COMPLETED")).toMatchObject({ tone: "success", canReady: false, canConfirm: false });
  });

  it("reads the credit per shop and in total", () => {
    const v = parsePickups(reply());
    expect(creditFor(v, SHOP).available).toBe("12000.00");
    expect(creditFor(v, ORDER).available).toBe("0");
    expect(totalAvailable(v)).toBe(12000);
  });

  it("a code is six digits", () => {
    expect([isPickupCode("123456"), isPickupCode("12345"), isPickupCode("12345a")]).toEqual([true, false, false]);
  });

  it("says how many tries are left after a wrong code", () => {
    const e = { code: "WRONG_CODE", http: 422, message: "wrong", details: { attempts_remaining: 1 }, class: "business", terminal: true } as const;
    expect(pickupRefusal(e)).toBe("That code is not right. 1 try left.");
    expect(pickupRefusal({ ...e, code: "NETWORK", details: null })).toMatch(/No connection/);
  });
});
