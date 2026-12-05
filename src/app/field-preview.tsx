// The B4c Today home on made-up figures, linked from /gallery: a
// verification surface in the app's active theme, never a product screen.
// Monvelo's sample holds tile is composed here (features never import each
// other's domain).
import { FieldPreviewScreen } from "@/features/field";
import { MonveloHoldsTileSample } from "@/features/monvelo";

export default function FieldPreviewRoute() {
  return <FieldPreviewScreen holdsSample={(state) => <MonveloHoldsTileSample span="1x1" state={state} />} />;
}
