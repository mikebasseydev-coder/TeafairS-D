// The reseller feature's public surface (B9, 2026-12-14): the premise-based
// retailer (PREMISE_RETAILER, no inventory): Today and earnings, Book Order
// in three fulfilment modes, and Orders. Account is the shared payout screen.
// State: store/shelf-store.ts keeps the last premise shelf in the tenant's
// encrypted MMKV, so Book Order works offline (Redmi 1.7, 2026-12-15). The
// home and the orders are live reads held in component memory; a cart lives
// in the Book screen's memory until it is queued; the order waits in the
// shared offline queue.
export { ResellerTodayScreen } from "./screens/ResellerTodayScreen";
export { BookOrderScreen } from "./screens/BookOrderScreen";
export { ResellerOrdersScreen } from "./screens/ResellerOrdersScreen";
export const RESELLER_ROLES = ["PREMISE_RETAILER"] as const;
