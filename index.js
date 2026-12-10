// The app's entry (Metro's "main"). Expo Router's own entry follows; first,
// in development only, LogBox drops two warnings.
//
// 1. "Disconnected from Metro" (Redmi check, 2026-12-10): when the phone's USB
// link resets (Airplane Mode off with USB tethering on), the adb tunnel to
// Metro drops and React Native raises its yellow "!" toast, which it pins
// 20 px above the window's bottom edge, over the tab bar labels at 360 dp and
// low on the sign-in screen. The app cannot place that toast (it is React
// Native's own overlay, absent from release builds). `pnpm dev:redmi` now
// restores the tunnels and says so in its terminal, which is where this
// belongs; the app's data and queue recover by themselves.
//
// 2. react-native-css-interop (NativeWind) reads react-native's ImageBackground
// at load, which RN 0.88 marks deprecated. The app never uses ImageBackground
// (Spec B §4: no image backgrounds), so the yellow banner only covered the tab
// bar on the device (Redmi check, 2026-12-03). require(), not import, so this
// runs before the entry loads. Remove once css-interop stops touching it.
const { LogBox } = require("react-native");

if (__DEV__) LogBox.ignoreLogs([/ImageBackground is deprecated/, /^Disconnected from Metro/]);

require("expo-router/entry");
