// Set or reset a password (B8a): the code from the email, then the new
// password twice. The code comes first because reading the email sends the
// app to the background, which wipes every typed password (Tier 3).
import { View } from "react-native";
import { Banner, Button, Field, OtpInput, Text } from "@/shared/ui";

// `__DEV__` is false in every release bundle, so Metro drops this require and
// the dev helper never ships (see DevCodeFill.tsx).
const DevCodeFill: typeof import("./DevCodeFill").DevCodeFill | null =
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  __DEV__ ? require("./DevCodeFill").DevCodeFill : null;

export type ResetStepProps = {
  email: string;
  code: string;
  newPassword: string;
  confirmPassword: string;
  codeAccepted: boolean;
  onChangeCode: (code: string) => void;
  onChangeNewPassword: (password: string) => void;
  onChangeConfirmPassword: (password: string) => void;
  onSubmit: () => void;
  onResend: () => void;
  onChangeEmail: () => void;
  secondsToResend: number;
  saving: boolean;
  sending: boolean;
  inputError: string | null;
  failure: string | null;
};

export function ResetStep(p: ResetStepProps) {
  return (
    <View style={{ gap: 16 }} testID="sign-in-reset">
      <Text variant="title">Set your password</Text>
      <Text color="muted">
        If {p.email} has a team account, we sent it a six-digit code. Enter the code first, then your new password.
      </Text>
      {p.codeAccepted ? null : (
        <>
          <OtpInput value={p.code} onChange={p.onChangeCode} label="Reset code" testID="sign-in-reset-code" />
          {DevCodeFill ? <DevCodeFill email={p.email} onCode={p.onChangeCode} /> : null}
        </>
      )}
      <Field
        label="New password"
        hint="At least 12 characters, with letters and digits."
        value={p.newPassword}
        onChangeText={p.onChangeNewPassword}
        secureTextEntry
        autoCapitalize="none"
        autoComplete="new-password"
        textContentType="newPassword"
        testID="sign-in-new-password"
      />
      <Field
        label="Confirm password"
        value={p.confirmPassword}
        onChangeText={p.onChangeConfirmPassword}
        onSubmitEditing={p.onSubmit}
        secureTextEntry
        autoCapitalize="none"
        autoComplete="new-password"
        textContentType="newPassword"
        testID="sign-in-confirm-password"
      />
      {p.inputError ? <Banner tone="warning" title={p.inputError} testID="sign-in-input-error" /> : null}
      {p.failure ? <Banner tone="danger" title={p.failure} testID="sign-in-failure" /> : null}
      <Button label="Save password and sign in" onPress={p.onSubmit} busy={p.saving} disabled={p.sending} testID="sign-in-reset-submit" />
      {p.codeAccepted ? null : (
        <Button
          label={p.secondsToResend > 0 ? `Send a new code in ${p.secondsToResend} s` : "Send a new code"}
          variant="secondary"
          onPress={p.onResend}
          busy={p.sending}
          disabled={p.secondsToResend > 0 || p.saving}
          testID="sign-in-reset-resend"
        />
      )}
      <Button label="Use another email" variant="secondary" onPress={p.onChangeEmail} testID="sign-in-change-email" />
    </View>
  );
}
