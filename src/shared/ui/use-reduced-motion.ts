// Reduced motion that follows the OS while the app runs. Reanimated's own
// useReducedMotion() reads the setting once at start-up, so switching Android's
// "Remove animations" on mid-session left the shimmer running (device check,
// Redmi 14C, 2026-11-29). AccessibilityInfo reports the change live.
import { useEffect, useState } from "react";
import { AccessibilityInfo } from "react-native";
import { useReducedMotion as useReducedMotionAtStart } from "react-native-reanimated";

export function useReducedMotion(): boolean {
  const atStart = useReducedMotionAtStart();
  const [live, setLive] = useState<boolean | null>(null);
  useEffect(() => {
    let alive = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((v) => {
        if (alive) setLive(v);
      })
      .catch(() => undefined);
    const sub = AccessibilityInfo.addEventListener("reduceMotionChanged", (v) => setLive(v));
    return () => {
      alive = false;
      sub.remove();
    };
  }, []);
  return live ?? atStart;
}
