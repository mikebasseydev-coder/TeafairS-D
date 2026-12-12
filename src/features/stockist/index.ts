// The stockist feature's public surface (B8b, 2026-12-12): the STOCKIST's
// Today, Orders and Stock tabs for the depots they run.
// Stateless: every read is live and held in component memory by useLiveRead;
// confirm, refuse and dispatch go to the shared offline queue; a typed code,
// a tracking note and a refusal reason live only in the screen's memory; the
// shop's phone is fetched on tap and handed to the dialler, never kept.
export { StockistOrdersScreen } from "./screens/StockistOrdersScreen";
export { StockistStockScreen, StockistTodayScreen } from "./screens/StockistHomeScreens";
export const STOCKIST_ROLES = ["STOCKIST"] as const;
