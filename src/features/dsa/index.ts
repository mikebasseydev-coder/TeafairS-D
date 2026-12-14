// The dsa feature's public surface (B9, 2026-12-14): the Direct Sales
// Agent's workspace (and the DSM's view of their team): premise retailers,
// pairing with nearby shop owners, their orders and the commission.
// Stateless: the workspace is a live server read held in component memory by
// useLiveRead; a registration being typed lives only in the screen's memory
// until it is sent, online, with a fresh key per try.
export { DsaHomeScreen } from "./screens/DsaHomeScreen";
export { RetailersScreen } from "./screens/RetailersScreen";
export { DsaOrdersScreen } from "./screens/DsaOrdersScreen";
export const DSA_WORKSPACE_ROLES = ["DSA", "DSM"] as const;
