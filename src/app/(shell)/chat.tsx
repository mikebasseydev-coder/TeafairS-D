// The Chat tab. B5 (2026-12-04): ZSM, TM, ASM, DSM and DSA get team chat,
// with messages sent through the offline queue. A phone opens a room as its
// own screen (/chat-room); a tablet shows it beside the rooms.
import { useRouter } from "expo-router";
import { useActiveRole } from "@/features/auth";
import { CHAT_ROLES, ChatTabScreen } from "@/features/chat";
import { ShellTabScreen } from "@/features/shell";

export default function ChatTab() {
  const role = useActiveRole();
  const router = useRouter();
  if (role && (CHAT_ROLES as readonly string[]).includes(role)) {
    return <ChatTabScreen onOpenRoom={() => router.push("/chat-room")} />;
  }
  return <ShellTabScreen tab="chat" />;
}
