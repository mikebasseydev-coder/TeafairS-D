// The catalogue feature's public surface (B7, 2026-12-06): the trade
// catalogue and the field checkout. Field reps (ZSA, ASA) order; shop owners
// read the same shelf without ordering. Its store, useCartStore, keeps the
// cart and the last catalogue in the tenant's encrypted MMKV so an order can
// be built with no signal; the order itself goes through the offline queue.
// Monvelo's panel and queued request are composed by the route (A6 §15).
export { CatalogueScreen } from "./screens/CatalogueScreen";
export { CartScreen, type CartScreenProps, type MonveloPanelArgs } from "./screens/CartScreen";
export { CataloguePreviewScreen, type CatalogueSampleState } from "./screens/CataloguePreviewScreen";
export { ORDERING_ROLES, READING_ROLES } from "./services/catalogue-reply";
export type { Settlement } from "./services/catalogue-service";
