// The account feature's public surface (B6, 2026-12-05): the manager
// Account and the Action Inbox for the ZSM, TM and ASA, opened from the
// header's Account button (no sixth tab), and their gallery samples.
// Stateless: the account and the inbox are live server reads held in
// component memory by useLiveRead; read marks go to the shared offline
// queue, and the ids marked on this phone live only in the inbox screen's
// memory until the server reads them back; the theme is the shell's prefs
// store; a name being edited lives in the screen's memory only; typed payout
// numbers (B8b) live only in the payout screen's memory until saved.
export { AccountScreen, type AccountScreenProps } from "./screens/AccountScreen";
export { InboxScreen } from "./screens/InboxScreen";
export { AccountPreviewScreen, type AccountSampleState } from "./screens/AccountPreviewScreen";
export { InboxPreviewScreen } from "./screens/InboxPreviewScreen";
export { ACCOUNT_ROLES, hasAccountScreen, type InboxItem, type InboxCategory } from "./services/account-reply";
// B8b Addition 2: Payout & verification (/payout, and the STOCKIST's Account tab)
export { PayoutScreen, type PayoutScreenProps } from "./screens/PayoutScreen";
export { PAYOUT_ROLES, hasPayout } from "./services/payout-reply";
