// The first step (B8a, user 2026-12-11): staff continue with a password; shop
// owners, POS agents and Monvelo partners ask for an emailed code. The screen
// never says which kind an address is; the hook does, by refusing a code to
// staff, and the flow then moves to the password step.
import { View } from "react-native";
import { Banner, Button, Field, Text } from "@/shared/ui";

export type EmailStepProps = {
  email: string;
  onChangeEmail: (email: string) => void;
  onPassword: () => void;
  onCode: () => void;
  busy: boolean;
  notice: string | null;
  inputError: string | null;
  failure: string | null;
};

export function EmailStep({ email, onChangeEmail, onPassword, onCode, busy, notice, inputError, failure }: EmailStepProps) {
  return (
    <View style={{ gap: 16 }} testID="sign-in-email">
      <Text variant="title">Sign in</Text>
      <Text color="muted">Team members sign in with a password. Shop and POS owners get a six-digit code by email.</Text>
      {notice ? <Banner tone="info" title={notice} testID="sign-in-notice" /> : null}
      <Field
        label="Email"
        value={email}
        onChangeText={onChangeEmail}
        onSubmitEditing={onPassword}
        autoCapitalize="none"
        autoComplete="email"
        keyboardType="email-address"
        textContentType="emailAddress"
        error={inputError ?? undefined}
        testID="sign-in-email-input"
      />
      {failure ? <Banner tone="danger" title={failure} testID="sign-in-failure" /> : null}
      <Button label="Sign in with password" onPress={onPassword} disabled={busy} testID="sign-in-with-password" />
      <Button label="Email me a code" variant="secondary" onPress={onCode} busy={busy} testID="sign-in-send" />
    </View>
  );
}
