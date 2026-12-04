import "../../global.css";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { useAuthBootstrap, useClaims, useUserId } from "@/features/auth";
import { useNavBinding, usePrefsBinding, useThemeChoice } from "@/features/shell";
import { useTenantBinding } from "@/features/tenant";
import { useOfflineQueue } from "@/shared/network/queue/use-offline-queue";
import { ThemeProvider } from "@/shared/ui";

export default function RootLayout() {
  useAuthBootstrap();
  useTenantBinding();
  usePrefsBinding();
  useNavBinding();
  // the offline queue: bound to the active tenant, drained while online (Spec B §8)
  const userId = useUserId();
  const { activeTenantId } = useClaims();
  useOfflineQueue(userId, activeTenantId);
  // the saved choice, else the active role's default (Spec B §4.2)
  const { theme } = useThemeChoice();
  return (
    <SafeAreaProvider>
      <ThemeProvider theme={theme}>
        <StatusBar style={theme === "dark" ? "light" : "dark"} />
        <Stack screenOptions={{ headerShown: false }} />
      </ThemeProvider>
    </SafeAreaProvider>
  );
}
