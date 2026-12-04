// The monvelo feature's public surface (A6 §15: it shares no store or service
// outside shared, auth and tenant). B4b adds the live dashboards; the
// workflow screens arrive with Spec C/D.
export { FinancingStatus, financingTone, financingLabel } from "./components/financing-tone";
export { MonveloTabScreen, MONVELO_DASHBOARD_ROLES } from "./dashboards/MonveloTabScreen";
export { MonveloPreviewScreen } from "./dashboards/MonveloPreviewScreen";
// B4c: the field agent's Today home places this tile in its own grid
export { MonveloHoldsTile, MonveloHoldsTileSample, type HoldsSampleState } from "./dashboards/HoldsTile";
// B4d: the shop owner's restock home places this tile in its own grid
export { MonveloOwnerCodesTile, MonveloOwnerCodesTileSample, type OwnerCodesSampleState } from "./dashboards/OwnerCodesTile";
