// The trade catalogue, read only, for a shop owner (B7): opened from the
// Restock home. Prices and stock of the shop's territory; no stepper, because
// orders go through the shop's field agent (ruling 2026-12-06).
import { Redirect, useRouter } from "expo-router";
import { useActiveRole } from "@/features/auth";
import { CatalogueScreen, READING_ROLES } from "@/features/catalogue";
import { useAccess, usePinUnlocked } from "@/features/tenant";

export default function CatalogueRoute() {
  const router = useRouter();
  const { ready, route } = useAccess();
  const unlocked = usePinUnlocked();
  const role = useActiveRole();
  if (ready && (route !== "pin" || !unlocked)) return <Redirect href="/" />;
  if (ready && !(role && (READING_ROLES as readonly string[]).includes(role))) return <Redirect href="/" />;
  return (
    <CatalogueScreen
      onReview={() => {}}
      onBack={() => (router.canGoBack() ? router.back() : router.replace("/restock"))}
      testID="catalogue-read"
    />
  );
}
