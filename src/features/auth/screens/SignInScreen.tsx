// Sign-in is one of the few brand moments (Spec B §4.1): the emblem shows here.
// B8a (2026-12-11): staff use a password; shop owners, POS agents and Monvelo
// partners use the emailed code; a first or forgotten password is set with a
// reset code.
import { View } from "react-native";
import { Emblem, Screen } from "@/shared/ui";
import { CodeStep } from "../components/CodeStep";
import { EmailStep } from "../components/EmailStep";
import { PasswordStep } from "../components/PasswordStep";
import { ResetStep } from "../components/ResetStep";
import { useSignIn } from "../hooks/use-sign-in";

export function SignInScreen() {
  const s = useSignIn();
  const failure = s.failure?.message ?? null;
  return (
    <Screen testID="sign-in">
      <View style={{ gap: 24, width: "100%", maxWidth: 440, alignSelf: "center", paddingTop: 32 }}>
        <View className="items-center" testID="sign-in-emblem">
          <Emblem size={112} />
        </View>
        {s.step === "email" ? (
          <EmailStep
            email={s.email}
            onChangeEmail={s.setEmail}
            onPassword={s.toPassword}
            onCode={() => void s.send(s.email)}
            busy={s.busy === "sending"}
            notice={s.notice}
            inputError={s.inputError}
            failure={failure}
          />
        ) : s.step === "password" ? (
          <PasswordStep
            email={s.email}
            password={s.password}
            onChangePassword={s.setPassword}
            onSubmit={() => void s.signIn()}
            onReset={() => void s.requestReset()}
            onChangeEmail={s.backToEmail}
            signing={s.busy === "signing"}
            sending={s.busy === "sending"}
            notice={s.notice}
            inputError={s.inputError}
            failure={failure}
          />
        ) : s.step === "reset" ? (
          <ResetStep
            email={s.email}
            code={s.code}
            newPassword={s.newPassword}
            confirmPassword={s.confirmPassword}
            codeAccepted={s.codeAccepted}
            onChangeCode={s.setCode}
            onChangeNewPassword={s.setNewPassword}
            onChangeConfirmPassword={s.setConfirmPassword}
            onSubmit={() => void s.savePassword()}
            onResend={() => void s.requestReset()}
            onChangeEmail={s.backToEmail}
            secondsToResend={s.secondsToResend}
            saving={s.busy === "saving"}
            sending={s.busy === "sending"}
            inputError={s.inputError}
            failure={failure}
          />
        ) : (
          <CodeStep
            email={s.email}
            code={s.code}
            onChangeCode={s.setCode}
            onSubmit={() => void s.verify()}
            onResend={() => void s.resend()}
            onChangeEmail={s.backToEmail}
            secondsToResend={s.secondsToResend}
            busy={s.busy === "sending" || s.busy === "verifying" ? s.busy : "idle"}
            inputError={s.inputError}
            failure={failure}
          />
        )}
      </View>
    </Screen>
  );
}
