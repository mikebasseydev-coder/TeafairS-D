// The pickup feature's public surface (B9, 2026-12-14): the shop owner's
// pickup counter for paired premise retailers, and the shop's stock credit.
// Stateless: the counter and the credit are a live server read held in
// component memory by useLiveRead; a typed code lives only in the screen's
// memory until it is sent, online, with a fresh key per try.
export { PickupsScreen } from "./screens/PickupsScreen";
export const PICKUP_ROLES = ["RETAIL_SHOP_OWNER"] as const;
