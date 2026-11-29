// Jest stand-in for react-native-reanimated (its native worklets runtime does
// not load under Jest). It covers what src/ uses: useReducedMotion and the
// shimmer's animation calls. Shared values hold plain numbers; animations are
// their target value; nothing runs on a UI thread.
const { View } = require("react-native");

function useSharedValue(initial) {
  const v = { value: initial };
  v.get = () => v.value;
  v.set = (next) => {
    v.value = next;
  };
  return v;
}

module.exports = {
  __esModule: true,
  default: { View },
  useReducedMotion: () => true,
  useSharedValue,
  useAnimatedStyle: (fn) => fn(),
  withTiming: (to) => to,
  withRepeat: (anim) => anim,
  cancelAnimation: () => undefined,
  Easing: { ease: (t) => t, inOut: (f) => f },
};
