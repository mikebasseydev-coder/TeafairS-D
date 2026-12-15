// Staff sign-in (B8a): the password, or a code to set or reset it. The
// password lives in the Tier 3 store only and is wiped on every submit.
import { View } from "react-native";
import { Banner, Button, Field, Text } from "@/shared/ui";

export type PasswordStepProps = {
  email: string;
  password: string;
  onChangePassword: (password: string) => void;
  onSubmit: () => void;
  onReset: () => void;
  onChangeEmail: () => void;
  signing: boolean;
  sending: boolean;
  notice: string | null;
  inputError: string | null;
  failure: string | null;
};

export function PasswordStep(p: PasswordStepProps) {
  return (
    <View style={{ gap: 16 }} testID="sign-in-password">
      <Text variant="title">Enter your password</Text>
      <Text color="muted">Signing in as {p.email}.</Text>
      <Text color="muted" testID="sign-in-first-password-hint">
        No password yet (a new invitation), or forgotten it? Tap “Set or reset password” and we email you a six-digit code.
      </Text>
      {p.notice ? <Banner tone="info" title={p.notice} testID="sign-in-notice" /> : null}
      <Field
        label="Password"
        value={p.password}
        onChangeText={p.onChangePassword}
        onSubmitEditing={p.onSubmit}
        secureTextEntry
        autoCapitalize="none"
        autoComplete="current-password"
        textContentType="password"
        error={p.inputError ?? undefined}
        testID="sign-in-password-input"
      />
      {p.failure ? <Banner tone="danger" title={p.failure} testID="sign-in-failure" /> : null}
      <Button label="Sign in" onPress={p.onSubmit} busy={p.signing} disabled={p.sending} testID="sign-in-password-submit" />
      <Button
        label="Set or reset password"
        variant="secondary"
        onPress={p.onReset}
        busy={p.sending}
        disabled={p.signing}
        testID="sign-in-reset-start"
      />
      <Button label="Use another email" variant="secondary" onPress={p.onChangeEmail} testID="sign-in-change-email" />
    </View>
  );
}
