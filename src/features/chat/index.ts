// The chat feature's public surface (B5, 2026-12-04): team chat for ZSM,
// TM, ASM, DSM and DSA. Its store holds the composer's drafts and the open
// room per tenant; messages are read live and a message waiting to send
// lives in the shared offline queue.
export { ChatTabScreen, ChatRoomScreen } from "./screens/ChatScreens";
export { ChatPreviewScreen } from "./screens/ChatPreviewScreen";
export { CHAT_ROLES } from "./services/chat-reply";
