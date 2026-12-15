// The account sheet: the theme (the header's quick toggle, Spec B §4.2), the
// PIN change (tenant shells only: the PIN belongs to a membership) and sign-out.
// In development builds only, a way into the gallery from a signed-in session
// (Redmi check, 2026-12-03); `__DEV__` is false in release bundles, so the
// button and its route push are dropped there.
import { useRouter } from "expo-router";
import { useSignOut } from "@/features/auth";
import { Button, Sheet, ThemeChoice } from "@/shared/ui";
import { useThemeChoice } from "../hooks/use-theme-choice";

export type AccountSheetProps = { visible: boolean; onClose: () => void; onChangePin?: () => void; onOpenPayout?: () => void; onOpenTraining?: () => void };

export function AccountSheet({ visible, onClose, onChangePin, onOpenPayout, onOpenTraining }: AccountSheetProps) {
  const theme = useThemeChoice();
  const out = useSignOut();
  const router = useRouter();
  return (
    <Sheet visible={visible} onClose={onClose} title="Account" testID="account-sheet">
      <ThemeChoice choice={theme.choice} roleDefault={theme.roleDefault} onChoose={(t) => (t ? theme.setTheme(t) : theme.clearTheme())} />
      {onChangePin ? (
        <Button
          label="Change PIN"
          variant="secondary"
          onPress={() => {
            onClose();
            onChangePin();
          }}
          testID="account-change-pin"
        />
      ) : null}
      {onOpenPayout ? (
        <Button
          label="Payout & verification"
          variant="secondary"
          onPress={() => {
            onClose();
            onOpenPayout();
          }}
          testID="account-payout"
        />
      ) : null}
      {onOpenTraining ? (
        <Button
          label="Training guide & sandbox"
          variant="secondary"
          onPress={() => {
            onClose();
            onOpenTraining();
          }}
          testID="account-training"
        />
      ) : null}
      {__DEV__ ? (
        <Button
          label="Open Gallery"
          variant="secondary"
          onPress={() => {
            onClose();
            router.push("/gallery");
          }}
          testID="account-gallery"
        />
      ) : null}
      <Button label="Sign out" variant="secondary" onPress={() => void out.signOut()} busy={out.busy} testID="sign-out" />
    </Sheet>
  );
}
