// The B6 Account on made-up figures, linked from /gallery: a verification
// surface in the app's active theme, never a product screen. Monvelo's
// sample count is composed here (features never import each other's domain).
import { AccountPreviewScreen } from "@/features/account";
import { MonveloDecisionsStatSample } from "@/features/monvelo";

export default function AccountPreviewRoute() {
  return (
    <AccountPreviewScreen
      decisions={(role, offline) => <MonveloDecisionsStatSample state={offline ? "offline" : role === "TM" ? "approvals" : role === "ZSM" ? "watching" : "holds"} />}
    />
  );
}
