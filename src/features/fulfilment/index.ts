// The fulfilment feature's public surface (B5b, 2026-12-04): Deliveries, the
// A5 web-order dispatch and the buyer's delivery code, for the LM (its
// Dispatch and Deliveries tabs) and the ZSM, TM and DSM (from Home).
// Stateless: the orders are a live server read held in component memory; a
// typed delivery code lives only in the screen's memory and is cleared once
// tried (never stored); a queued dispatch lives in the shared offline queue.
export { DeliveriesScreen } from "./screens/DeliveriesScreen";
export { DeliveriesPreviewScreen } from "./screens/DeliveriesPreviewScreen";
export { FULFILMENT_ROLES, FIELD_FULFILMENT_ROLES } from "./services/fulfilment-reply";
