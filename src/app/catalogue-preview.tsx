// The B7 catalogue and cart on made-up stock, linked from /gallery: a
// verification surface, never a product screen. Monvelo's sample panel is
// composed here (features never import each other's domain).
import { CataloguePreviewScreen } from "@/features/catalogue";
import { MonveloCheckoutPanelSample } from "@/features/monvelo";

export default function CataloguePreviewRoute() {
  return (
    <CataloguePreviewScreen
      monvelo={(a, consent) => (
        <MonveloCheckoutPanelSample state={consent ? "onboard-owner" : "available"} amounts={a.amounts} chosen={a.chosen} onState={a.onState} />
      )}
    />
  );
}
