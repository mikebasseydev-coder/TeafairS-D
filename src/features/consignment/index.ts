// The consignment feature's public surface (B8d, 2026-12-14): the stockist
// depots as consignment fulfilment centres. The logistics manager sees every
// depot's stock live, releases paid orders to a depot and reconciles each
// depot at the close of the Lagos business day; Finance and the TENANT_ADMIN
// read the reconciliation.
// Stateless: every read is live and held in component memory by useLiveRead;
// a release, a run and a sign-off are online only with a fresh key per try,
// and a typed sign-off note lives only in the screen's memory until it is sent.
export { CobScreen, ConsignmentScreen, StockistInventoryScreen } from "./screens/ConsignmentScreens";
/** Who sees the depots' stock (get_stockist_inventory). */
export const CONSIGNMENT_ROLES = ["LOGISTICS_MANAGER", "TENANT_ADMIN"] as const;
/** Who reads the close-of-business reconciliation (get_stockist_cob). */
export const COB_ROLES = ["LOGISTICS_MANAGER", "FINANCE_OFFICER", "TENANT_ADMIN"] as const;
