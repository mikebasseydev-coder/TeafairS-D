// The Action Inbox (B6), opened from the Account screen. Where an update
// leads depends on the role's tabs, which only src/app knows: a hold to the
// Monvelo tab, a delivery to Deliveries, a ticket or a message to Chat; with
// no such place in the role's shell the update is only marked read.
import { Redirect, useRouter } from "expo-router";
import { InboxScreen, hasAccountScreen, type InboxItem } from "@/features/account";
import { useActiveRole } from "@/features/auth";
import { tabsForRole } from "@/features/shell";
import { useAccess, usePinUnlocked } from "@/features/tenant";

export default function InboxRoute() {
  const router = useRouter();
  const { ready, route } = useAccess();
  const unlocked = usePinUnlocked();
  const role = useActiveRole();
  if (ready && (route !== "pin" || !unlocked)) return <Redirect href="/" />;
  if (ready && !hasAccountScreen(role)) return <Redirect href="/" />;
  const tabs: string[] = role ? tabsForRole(role) : [];
  const open = (item: InboxItem) => {
    if (item.category === "monvelo" && tabs.includes("monvelo")) router.navigate("/monvelo");
    else if (item.category === "delivery" && role !== "ASA") router.push("/fulfilment");
    else if ((item.category === "support" || item.category === "chat") && tabs.includes("chat")) router.navigate("/chat");
  };
  // back to the Account already on the stack, never a second one; a cold open (a link) lands a fresh one
  return <InboxScreen onBack={() => (router.canGoBack() ? router.dismissTo("/account") : router.replace("/account"))} onOpenItem={open} />;
}
