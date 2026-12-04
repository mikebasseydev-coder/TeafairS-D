// The field feature's public surface (B4c, 2026-12-04): the ZSA and ASA Today
// home and its gallery samples. It holds no store: the day is read live and
// kept in component memory only; the queue counts are shared's.
// Stateless: every figure is a live server read (get_field_agent_today) held
// in component memory by useLiveRead and dropped when the screen closes; the
// "Waiting to send" count is the queue's, read from src/shared/network/queue.
export { FieldTodayScreen } from "./screens/FieldTodayScreen";
export { FieldPreviewScreen, type HoldsSample } from "./screens/FieldPreviewScreen";
export { FIELD_TODAY_ROLES } from "./services/today-reply";
