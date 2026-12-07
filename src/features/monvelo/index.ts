// The monvelo feature's public surface (A6 §15: it shares no store or service
// outside shared, auth and tenant). B4b adds the live dashboards; the
// workflow screens arrive with Spec C/D.
// Stateless: Monvelo figures are money and exposure, read live and never
// cached on the device (B4b ruling); each screen holds its read in component
// memory, and the period choice is screen state. B5b's Fundings tab keeps a
// started payment page in screen memory only; money is never queued (B7's
// financing request is queued behind its order: a request, never a payment). The workflow screens (Spec
// C/D) bring a store when they bring client state.
export { FinancingStatus, financingTone, financingLabel } from "./components/financing-tone";
export { MonveloTabScreen, MONVELO_DASHBOARD_ROLES } from "./dashboards/MonveloTabScreen";
export { MonveloPreviewScreen } from "./dashboards/MonveloPreviewScreen";
// B4c: the field agent's Today home places this tile in its own grid
export { MonveloHoldsTile, MonveloHoldsTileSample, type HoldsSampleState } from "./dashboards/HoldsTile";
// B5b: the agent's Fundings tab (Fund opens Paystack's bank-transfer page)
export { FundingsScreen } from "./funding/FundingsScreen";
export { FundingsPreviewScreen } from "./funding/FundingsPreviewScreen";
// B4d: the shop owner's restock home places this tile in its own grid
export { MonveloOwnerCodesTile, MonveloOwnerCodesTileSample, type OwnerCodesSampleState } from "./dashboards/OwnerCodesTile";
// B6: the manager Account strip places this count in its own row
export { MonveloDecisionsStat, MonveloDecisionsStatSample, type DecisionsSampleState } from "./dashboards/DecisionsStat";
// B7: the catalogue's cart places this panel under "How the shop pays", and
// the route queues the request behind the order it finances
export {
  MonveloCheckoutPanel,
  MonveloCheckoutPanelSample,
  type MonveloCheckoutState,
  type MonveloCheckoutSample,
} from "./checkout/MonveloCheckoutPanel";
export { queueMonveloRequest } from "./checkout/checkout-service";
