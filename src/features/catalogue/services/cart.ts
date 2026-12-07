// The cart's arithmetic (B7), pure. A product is bought in packs (its
// break-bulk size) and cartons; the order sends one line per product with the
// bottles of both (place_trade_order refuses a product on two lines), always
// a whole number of packs, because a carton is a whole number of packs
// (break_bulk_units divides carton_units, a table CHECK). Prices are per unit,
// so a line's total is bottles × unit price, which equals the server's.
import type { Product } from "./catalogue-reply";

export type PackUnit = "PACK" | "CARTON";
export type CartLine = { packs: number; cartons: number };
export type Cart = Record<string, CartLine>;

/** Bottles in one of this unit; null when the product has no such unit. */
export function unitSize(p: Product, unit: PackUnit): number | null {
  if (unit === "PACK") return p.pack_units;
  return p.carton_units != null && p.carton_units > p.pack_units ? p.carton_units : null;
}

/** A unit's price, from the per-unit trade price (the server's own arithmetic). */
export function unitPrice(p: Product, unit: PackUnit): number | null {
  const size = unitSize(p, unit);
  return size == null ? null : round2(size * p.unit_price);
}

export function bottlesOf(p: Product, line: CartLine | undefined): number {
  if (!line) return 0;
  return line.packs * p.pack_units + line.cartons * (unitSize(p, "CARTON") ?? 0);
}

/** How many more of this unit fit the known stock; Infinity when stock is unknown. */
export function roomFor(p: Product, line: CartLine | undefined, unit: PackUnit): number {
  const size = unitSize(p, unit);
  if (size == null) return 0;
  if (p.stock.status === "out") return 0;
  if (p.stock.available == null) return Number.POSITIVE_INFINITY;
  return Math.max(0, Math.floor((p.stock.available - bottlesOf(p, line)) / size));
}

export const MAX_UNITS_PER_LINE = 999;

/** The cart after a step of +1 or -1 of a unit; refuses past stock or below zero. */
export function step(cart: Cart, p: Product, unit: PackUnit, delta: 1 | -1): Cart {
  const line = cart[p.sku_code] ?? { packs: 0, cartons: 0 };
  const key = unit === "PACK" ? "packs" : "cartons";
  if (delta > 0 && (roomFor(p, line, unit) < 1 || line[key] >= MAX_UNITS_PER_LINE)) return cart;
  const next = { ...line, [key]: Math.max(0, line[key] + delta) };
  if (next[key] === line[key]) return cart;
  return withLine(cart, p.sku_code, next);
}

export function removeLine(cart: Cart, sku: string): Cart {
  if (!(sku in cart)) return cart;
  const { [sku]: _gone, ...rest } = cart;
  return rest;
}

function withLine(cart: Cart, sku: string, line: CartLine): Cart {
  if (line.packs === 0 && line.cartons === 0) return removeLine(cart, sku);
  return { ...cart, [sku]: line };
}

export type CartRow = { product: Product; line: CartLine; bottles: number; total: number };
export type CartSummary = { rows: CartRow[]; units: number; bottles: number; subtotal: number };

/** Rows in catalogue order; a line whose product left the catalogue is dropped. */
export function summarise(cart: Cart, products: readonly Product[]): CartSummary {
  const rows: CartRow[] = [];
  let units = 0;
  let bottles = 0;
  let subtotal = 0;
  for (const p of products) {
    const line = cart[p.sku_code];
    if (!line) continue;
    const b = bottlesOf(p, line);
    if (b === 0) continue;
    const total = round2(b * p.unit_price);
    rows.push({ product: p, line, bottles: b, total });
    units += line.packs + line.cartons;
    bottles += b;
    subtotal = round2(subtotal + total);
  }
  return { rows, units, bottles, subtotal };
}

/** place_trade_order's p_lines: one line per product, in bottles. */
export function orderLines(summary: CartSummary): { sku_code: string; qty: number }[] {
  return summary.rows.map((r) => ({ sku_code: r.product.sku_code, qty: r.bottles }));
}

/** "2 cartons + 1 pack" — the line's make-up in words. */
export function lineWords(line: CartLine): string {
  const parts: string[] = [];
  if (line.cartons) parts.push(`${line.cartons} carton${line.cartons === 1 ? "" : "s"}`);
  if (line.packs) parts.push(`${line.packs} pack${line.packs === 1 ? "" : "s"}`);
  return parts.join(" + ");
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
