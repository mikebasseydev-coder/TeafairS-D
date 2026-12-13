// The finance feature's public surface (B8c, 2026-12-13): the bank transfer
// clearance that opens the Central/Regional warehouse gate.
// Stateless: the list is a live server read held in component memory by
// useLiveRead; a typed transfer reference lives only in the screen's memory
// until it is sent, online, with a fresh key per try.
export { TransfersScreen } from "./screens/TransfersScreen";
export const FINANCE_ROLES = ["FINANCE_OFFICER", "TENANT_ADMIN"] as const;
