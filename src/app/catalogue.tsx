// The trade catalogue opened from the Restock home (B7). A shop owner orders
// for their own shop here and reviews the cart at /cart (user ruling
// 2026-12-08); a POS agent who owns a shop reads the same shelf without
// ordering (B4d). Prices and stock are those of the shop's territory.
import { Redirect, useRouter } from "expo-router";
import { useActiveRole } from "@/features/auth";
import { CatalogueScreen, ORDERING_ROLES, READING_ROLES } from "@/features/catalogue";
import { useAccess, usePinUnlocked } from "@/features/tenant";

const has = (list: readonly string[], role: string | null) => role != null && list.includes(role);

export default function CatalogueRoute() {
  const router = useRouter();
  const { ready, route } = useAccess();
  const unlocked = usePinUnlocked();
  const role = useActiveRole();
  if (ready && (route !== "pin" || !unlocked)) return <Redirect href="/" />;
  const orders = has(ORDERING_ROLES, role);
  if (ready && !orders && !has(READING_ROLES, role)) return <Redirect href="/" />;
  return (
    <CatalogueScreen
      onReview={() => router.push("/cart")}
      onBack={() => (router.canGoBack() ? router.back() : router.replace("/restock"))}
      testID={orders ? "catalogue-owner" : "catalogue-read"}
    />
  );
}
