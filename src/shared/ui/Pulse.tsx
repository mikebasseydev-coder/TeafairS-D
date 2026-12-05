// The pulse block (Spec B §4.3): the skeleton colour fading between full and
// half opacity, Tailwind's `animate-pulse` timing (2 s a cycle). Our own, not
// the NativeWind class: react-native-css-interop starts class animations while
// rendering, which wrote shared values during render and raised Reanimated's
// strict-mode warning on device (B3 device check, 2026-11-30). As in Shimmer,
// the animation starts in an effect and stops on unmount.
import { useEffect } from "react";
import type { DimensionValue } from "react-native";
import Animated, { Easing, cancelAnimation, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from "react-native-reanimated";

export type PulseProps = { width: DimensionValue; height: number; radius: number; color: string };

const HALF_CYCLE_MS = 1000;

export function Pulse({ width, height, radius, color }: PulseProps) {
  const opacity = useSharedValue(1);

  useEffect(() => {
    opacity.set(withRepeat(withTiming(0.5, { duration: HALF_CYCLE_MS, easing: Easing.inOut(Easing.ease) }), -1, true));
    return () => cancelAnimation(opacity);
  }, [opacity]);

  const fade = useAnimatedStyle(() => ({ opacity: opacity.get() }));

  return <Animated.View style={[{ width, height, borderRadius: radius, backgroundColor: color }, fade]} />;
}
