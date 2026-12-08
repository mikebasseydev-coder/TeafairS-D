// The cart review (B7), opened from the catalogue's cart bar: a field rep's,
// or a shop owner's for their own shop (2026-12-08).
// Monvelo's panel and its queued request are composed here, because the
// catalogue feature never imports Monvelo (A6 §15): the panel reads the
// shop's eligibility live, and once the order is queued the request is queued
// behind it, naming the order by the order's own queue key.
import { Redirect, useRouter } from "expo-router";
import { useActiveRole } from "@/features/auth";
import { CartScreen, ORDERING_ROLES } from "@/features/catalogue";
import { MonveloCheckoutPanel, queueMonveloRequest } from "@/features/monvelo";
import { useAccess, usePinUnlocked } from "@/features/tenant";

export default function CartRoute() {
  const router = useRouter();
  const { ready, route } = useAccess();
  const unlocked = usePinUnlocked();
  const role = useActiveRole();
  if (ready && (route !== "pin" || !unlocked)) return <Redirect href="/" />;
  if (ready && !(role && (ORDERING_ROLES as readonly string[]).includes(role))) return <Redirect href="/" />;
  return (
    <CartScreen
      onBack={() => (router.canGoBack() ? router.back() : router.replace(role === "RETAIL_SHOP_OWNER" ? "/restock" : "/orders"))}
      monveloPanel={(a) => <MonveloCheckoutPanel shopId={a.shopId} amounts={a.amounts} chosen={a.chosen} onState={a.onState} />}
      afterQueued={(orderKey, settlement, shopName) => {
        if (settlement !== "MONVELO") return false;
        queueMonveloRequest(orderKey, shopName);
        return true;
      }}
    />
  );
}
