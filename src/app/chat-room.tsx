// One chat room on its own screen (B5, phone), pushed over the shell; Back
// returns to the rooms. Reached only signed in, past the PIN gate.
import { Redirect, useRouter } from "expo-router";
import { useCallback } from "react";
import { ChatRoomScreen } from "@/features/chat";
import { useAccess, usePinUnlocked } from "@/features/tenant";

export default function ChatRoomRoute() {
  const router = useRouter();
  const { ready, route } = useAccess();
  const unlocked = usePinUnlocked();
  const back = useCallback(() => (router.canGoBack() ? router.back() : router.replace("/chat")), [router]);
  if (ready && (route !== "pin" || !unlocked)) return <Redirect href="/" />;
  return <ChatRoomScreen onBack={back} onOpenQueue={() => router.push("/queue")} />;
}
