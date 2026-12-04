// The restock feature's public surface (B4d, 2026-12-04): the shop owner's
// restock home and its gallery samples. It holds no store: both reads live in
// component memory only, and the buy-again list is cached server-side (60 s).
// Stateless: both reads are server reads held in component memory (the
// active orders live, buy again and invoices through the 60 s restock-read
// cache on the server); nothing about a shop owner's orders stays on the phone.
export { RestockHomeScreen } from "./screens/RestockHomeScreen";
export { RestockPreviewScreen, type CodesSample, type CodesSampleState } from "./screens/RestockPreviewScreen";
export { RESTOCK_ROLES } from "./services/restock-reply";
