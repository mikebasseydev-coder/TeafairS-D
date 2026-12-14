// The Book tab (B9): the premise retailer orders for its premise.
import { useRouter } from "expo-router";
import { useActiveRole } from "@/features/auth";
import { BookOrderScreen, RESELLER_ROLES } from "@/features/reseller";
import { ShellTabScreen } from "@/features/shell";

export default function BookTab() {
  const role = useActiveRole();
  const router = useRouter();
  if (role && (RESELLER_ROLES as readonly string[]).includes(role)) return <BookOrderScreen testID="tab-book" onPlaced={() => router.navigate("/orders")} />;
  return <ShellTabScreen tab="book" />;
}
