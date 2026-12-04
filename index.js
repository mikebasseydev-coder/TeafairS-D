// The app's entry (Metro's "main"). Expo Router's own entry follows; first,
// in development only, LogBox drops one third-party warning:
// react-native-css-interop (NativeWind) reads react-native's ImageBackground
// at load, which RN 0.88 marks deprecated. The app never uses ImageBackground
// (Spec B §4: no image backgrounds), so the yellow banner only covered the tab
// bar on the device (Redmi check, 2026-12-03). require(), not import, so this
// runs before the entry loads. Remove once css-interop stops touching it.
const { LogBox } = require("react-native");

if (__DEV__) LogBox.ignoreLogs([/ImageBackground is deprecated/]);

require("expo-router/entry");
