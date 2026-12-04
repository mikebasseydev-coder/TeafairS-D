// The shimmer block (Spec B §4.3): a highlight band sweeps across the skeleton
// colour. Our own, not moti's Skeleton, which wrote shared values during render
// and raised Reanimated's strict-mode warning on device. The animation starts
// in an effect and stops on unmount.
import { useEffect, useState } from "react";
import { StyleSheet, View, type DimensionValue } from "react-native";
import Animated, { Easing, cancelAnimation, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from "react-native-reanimated";
import { LinearGradient } from "expo-linear-gradient";

export type ShimmerProps = { width: DimensionValue; height: number; radius: number; base: string; highlight: string };

const SWEEP_MS = 1200;

export function Shimmer({ width, height, radius, base, highlight }: ShimmerProps) {
  const [w, setW] = useState(0);
  const progress = useSharedValue(0);

  useEffect(() => {
    if (!w) return;
    progress.set(0);
    progress.set(withRepeat(withTiming(1, { duration: SWEEP_MS, easing: Easing.inOut(Easing.ease) }), -1, false));
    return () => cancelAnimation(progress);
  }, [w, progress]);

  const band = useAnimatedStyle(() => ({ transform: [{ translateX: (progress.get() * 2 - 1) * w }] }));

  return (
    <View
      onLayout={(e) => setW(e.nativeEvent.layout.width)}
      style={{ width, height, borderRadius: radius, overflow: "hidden", backgroundColor: base }}
    >
      <Animated.View style={[StyleSheet.absoluteFill, band]}>
        <LinearGradient colors={[base, highlight, base]} start={{ x: 0, y: 0.5 }} end={{ x: 1, y: 0.5 }} style={StyleSheet.absoluteFill} />
      </Animated.View>
    </View>
  );
}
