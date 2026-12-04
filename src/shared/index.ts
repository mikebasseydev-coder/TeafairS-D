// The shared layer's public surface. `shared` imports no feature (Spec B §3).
export * from "./tokens";
export * from "./ui";
export { rpc, type RpcArgs, type RpcReturn } from "./network/rpc";
export { gateway } from "./network/gateway";
export { APP_RPCS, type AppRpcName } from "./network/rpc-map";
export { GATEWAY_NAMES, gatewaySchemas, type GatewayName, type GatewayBody } from "./network/gateways";
export { fromGateway, fromPostgrest, networkError, type AppError, type Result } from "./network/errors";
export { LIVE_POLL_MS, OFFLINE, tileState, useLiveRead, type LiveRead } from "./network/live-read";
export { queueTone, queueLabel, type QueueStatus } from "./network/queue/queue-tone";
export { useQueueStatusStore, selectPending, selectAttention, type QueueCounts } from "./network/queue/queue-status-store";
export { registerReset, runResets, type ResetScope } from "./storage/reset-registry";
export { log, setLogSink } from "./observability/log";
export { supabase } from "./network/supabase";
export { newIdempotencyKey, UUID_V4 } from "./network/idempotency";
export { openUserStore, openTenantStore, namespaceId, forgetOpenStores } from "./storage/mmkv";
export { createBindableStorage, type BindableStorage } from "./storage/bindable-storage";
export { registerTier3 } from "./storage/tier3";
export { claimDevice } from "./storage/device";
