// The warehouse feature's public surface (B8b, B8c): the fulfilment desks.
// The STOCKIST's depot ("depot") and the logistics manager's Central and
// Regional warehouses ("warehouse") share one Today, Orders and Stock.
// Stateless: every read is live and held in component memory by useLiveRead;
// confirm, refuse and dispatch go to the shared offline queue; a typed code,
// a tracking note and a refusal reason live only in the screen's memory; the
// shop's phone is fetched on tap and handed to the dialler, never kept.
export { DeskOrdersScreen } from "./screens/DeskOrdersScreen";
export { DeskStockScreen, DeskTodayScreen } from "./screens/DeskHomeScreens";
export type { Desk } from "./services/desk-reply";
