// The B4d restock home on made-up figures, linked from /gallery: a
// verification surface in the app's active theme, never a product screen.
// Monvelo's sample delivery-code tile is composed here (features never import
// each other's domain).
import { MonveloOwnerCodesTileSample } from "@/features/monvelo";
import { RestockPreviewScreen } from "@/features/restock";

export default function RestockPreviewRoute() {
  return <RestockPreviewScreen codesSample={(state) => <MonveloOwnerCodesTileSample span="2x1" state={state} />} />;
}
