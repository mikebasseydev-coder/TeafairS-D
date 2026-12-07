import { PR_100, PR_200, RICE, SUGAR } from "../fixtures";
import type { Product } from "./catalogue-reply";
import { bottlesOf, lineWords, orderLines, removeLine, roomFor, step, summarise, unitPrice, unitSize, type Cart } from "./cart";

const ALL = [PR_200, PR_100, SUGAR, RICE];

function add(cart: Cart, p: Product, unit: "PACK" | "CARTON", n: number): Cart {
  let c = cart;
  for (let i = 0; i < n; i++) c = step(c, p, unit, 1);
  return c;
}

describe("cart (B7)", () => {
  it("sizes and prices PureRigin's packs and cartons from the per-bottle trade price", () => {
    expect(unitSize(PR_200, "PACK")).toBe(3);
    expect(unitSize(PR_200, "CARTON")).toBe(12);
    expect(unitPrice(PR_200, "PACK")).toBe(12000);
    expect(unitPrice(PR_200, "CARTON")).toBe(48000);
    expect(unitPrice(PR_100, "PACK")).toBe(15000);
    expect(unitPrice(PR_100, "CARTON")).toBe(60000);
  });

  it("has no carton unit when the carton is no bigger than the pack", () => {
    const loose = { ...PR_200, carton_units: 3 };
    expect(unitSize(loose, "CARTON")).toBeNull();
    expect(unitPrice({ ...PR_200, carton_units: null }, "CARTON")).toBeNull();
  });

  it("totals 2 cartons of 200ml and 1 pack of 100ml at ₦111,000, one line per product, in bottles", () => {
    const cart = add(add({}, PR_200, "CARTON", 2), PR_100, "PACK", 1);
    const s = summarise(cart, ALL);
    expect(s.subtotal).toBe(111000);
    expect(s.units).toBe(3);
    expect(s.bottles).toBe(30);
    expect(orderLines(s)).toEqual([
      { sku_code: "PURERIGIN-COCONUT-OIL-200ML", qty: 24 },
      { sku_code: "PURERIGIN-COCONUT-OIL-100ML", qty: 6 },
    ]);
  });

  it("merges packs and cartons of one product into one whole-pack line", () => {
    const cart = add(add({}, PR_200, "CARTON", 1), PR_200, "PACK", 2);
    expect(bottlesOf(PR_200, cart[PR_200.sku_code])).toBe(18);
    expect(18 % PR_200.pack_units).toBe(0);
    expect(orderLines(summarise(cart, ALL))).toEqual([{ sku_code: PR_200.sku_code, qty: 18 }]);
    expect(lineWords(cart[PR_200.sku_code])).toBe("1 carton + 2 packs");
  });

  it("never adds past the known stock, and adds nothing to an out-of-stock product", () => {
    // 18 bottles of 100ml: three packs of 6 fit, a fourth does not, nor any carton of 24
    const cart = add({}, PR_100, "PACK", 5);
    expect(cart[PR_100.sku_code]).toEqual({ packs: 3, cartons: 0 });
    expect(roomFor(PR_100, cart[PR_100.sku_code], "PACK")).toBe(0);
    expect(step({}, PR_100, "CARTON", 1)).toEqual({});
    expect(step({}, RICE, "PACK", 1)).toEqual({});
  });

  it("does not cap when stock is unknown", () => {
    const unknown = { ...PR_200, stock: { status: "unknown" as const, available: null } };
    expect(roomFor(unknown, undefined, "CARTON")).toBe(Number.POSITIVE_INFINITY);
  });

  it("drops a line stepped to zero, and Remove takes it out", () => {
    const one = add({}, SUGAR, "PACK", 1);
    expect(step(one, SUGAR, "PACK", -1)).toEqual({});
    expect(step({}, SUGAR, "PACK", -1)).toEqual({});
    expect(removeLine(add({}, SUGAR, "CARTON", 2), SUGAR.sku_code)).toEqual({});
  });

  it("returns the same cart object when nothing changes (no needless render)", () => {
    const cart = add({}, RICE, "PACK", 1);
    expect(step(cart, RICE, "PACK", 1)).toBe(cart);
  });

  it("ignores a cart line whose product left the catalogue", () => {
    const cart = add({}, PR_200, "PACK", 1);
    expect(summarise(cart, [SUGAR]).rows).toEqual([]);
  });
});
