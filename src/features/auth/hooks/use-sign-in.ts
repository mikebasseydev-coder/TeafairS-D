// The sign-in flow (Spec B §9.1; B8a, user 2026-12-11). The store holds the
// typed values; this hook sends them and wipes every code and password on
// submit.
//   - staff: email -> password -> session;
//   - shop owners, POS agents, Monvelo partner members: email -> code;
//   - a first or forgotten password: email -> reset code + new password ->
//     the code's short session sets the password -> a password sign-in (the
//     server gives a staff session no tenant until it starts with a password).
// The hook's refusal of a code to staff switches to the password step.
import { useCallback, useEffect, useState } from "react";
import {
  AUTH_COPY,
  requestCode,
  requestPasswordCode,
  setNewPassword,
  signInWithPassword,
  verifyCode,
  verifyPasswordCode,
  type AuthFailure,
} from "../services/auth-service";
import { useOtpStore } from "../store/otp-store";
import { useSessionStore } from "../store/session-store";
import { codeSchema, emailSchema, passwordSchema } from "../types";

export type SignInBusy = "idle" | "sending" | "verifying" | "signing" | "saving";

/** Shown on the email step when a staff session from before B8a was set aside. */
export const PASSWORD_NOW_NOTICE = "Your team account now signs in with a password. Sign in with it, or set one.";

export function useSignIn() {
  const otp = useOtpStore();
  const sessionStatus = useSessionStore((s) => s.status);
  const [busy, setBusy] = useState<SignInBusy>("idle");
  const [failure, setFailure] = useState<AuthFailure | null>(null);
  const [inputError, setInputError] = useState<string | null>(null);
  // the reset code was accepted, but the password was not saved: a retry
  // saves it on the same short session instead of spending another code
  const [codeAccepted, setCodeAccepted] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (otp.resendAvailableAt === null || now >= otp.resendAvailableAt) return;
    const t = setTimeout(() => setNow(Date.now()), 1000);
    return () => clearTimeout(t);
  }, [otp.resendAvailableAt, now]);

  const start = () => {
    setFailure(null);
    setInputError(null);
  };

  const parseEmail = (raw: string): string | null => {
    const parsed = emailSchema.safeParse(raw);
    if (parsed.success) return parsed.data;
    setInputError(parsed.error.issues[0]?.message ?? "Enter a valid email address.");
    return null;
  };

  /** The emailed code (shop owners, POS agents). Staff are moved to the password step. */
  const send = useCallback(async (raw: string) => {
    start();
    const email = parseEmail(raw);
    if (!email) return;
    setBusy("sending");
    const res = await requestCode(email);
    setBusy("idle");
    if (res.ok) {
      const t = Date.now();
      setNow(t);
      useOtpStore.getState().codeSent(email, t);
    } else if (res.failure.kind === "password_required") {
      useOtpStore.getState().toPassword(email, AUTH_COPY.password_required);
    } else setFailure(res.failure);
  }, []);

  const toPassword = useCallback((raw: string) => {
    start();
    const email = parseEmail(raw);
    if (email) useOtpStore.getState().toPassword(email);
  }, []);

  const verify = useCallback(async () => {
    const { email, code } = useOtpStore.getState();
    start();
    if (!codeSchema.safeParse(code).success) return setInputError("The code is six digits.");
    setBusy("verifying");
    const res = await verifyCode(email, code);
    setBusy("idle");
    if (res.ok) useOtpStore.getState().wipe();
    else {
      useOtpStore.getState().clearCode();
      setFailure(res.failure);
    }
    return res.ok;
  }, []);

  const signIn = useCallback(async () => {
    const { email, password } = useOtpStore.getState();
    start();
    if (!password) return setInputError("Enter your password.");
    setBusy("signing");
    const res = await signInWithPassword(email, password);
    setBusy("idle");
    if (res.ok) useOtpStore.getState().wipe();
    else {
      useOtpStore.getState().setPassword("");
      setFailure(res.failure);
    }
    return res.ok;
  }, []);

  const requestReset = useCallback(async () => {
    const { email } = useOtpStore.getState();
    start();
    setBusy("sending");
    const res = await requestPasswordCode(email);
    setBusy("idle");
    if (res.ok) {
      const t = Date.now();
      setNow(t);
      setCodeAccepted(false);
      useOtpStore.getState().resetCodeSent(email, t);
    } else setFailure(res.failure);
  }, []);

  const savePassword = useCallback(async () => {
    const { email, code, newPassword, confirmPassword } = useOtpStore.getState();
    start();
    if (!codeAccepted && !codeSchema.safeParse(code).success) return setInputError("The code is six digits.");
    const strong = passwordSchema.safeParse(newPassword);
    if (!strong.success) return setInputError(strong.error.issues[0]?.message ?? AUTH_COPY.weak_password);
    if (newPassword !== confirmPassword) return setInputError("The two passwords do not match.");
    setBusy("saving");
    if (!codeAccepted) {
      const verified = await verifyPasswordCode(email, code);
      if (!verified.ok) {
        setBusy("idle");
        useOtpStore.getState().clearCode();
        return setFailure(verified.failure);
      }
      setCodeAccepted(true);
    }
    const saved = await setNewPassword(newPassword);
    if (!saved.ok) {
      setBusy("idle");
      return setFailure(saved.failure);
    }
    const res = await signInWithPassword(email, newPassword);
    setBusy("idle");
    setCodeAccepted(false);
    if (res.ok) useOtpStore.getState().wipe();
    else {
      // saved but not signed in (a network drop): the password step, with the new password
      useOtpStore.getState().toPassword(email);
      setFailure(res.failure);
    }
    return res.ok;
  }, [codeAccepted]);

  const backToEmail = useCallback(() => {
    start();
    setCodeAccepted(false);
    useOtpStore.getState().backToEmail();
  }, []);

  const secondsToResend = otp.resendAvailableAt === null ? 0 : Math.max(0, Math.ceil((otp.resendAvailableAt - now) / 1000));

  return {
    step: otp.step,
    email: otp.email,
    code: otp.code,
    password: otp.password,
    newPassword: otp.newPassword,
    confirmPassword: otp.confirmPassword,
    notice: otp.notice ?? (otp.step === "email" && sessionStatus === "passwordRequired" ? PASSWORD_NOW_NOTICE : null),
    codeAccepted,
    setEmail: otp.setEmail,
    setCode: otp.setCode,
    setPassword: otp.setPassword,
    setNewPassword: otp.setNewPassword,
    setConfirmPassword: otp.setConfirmPassword,
    backToEmail,
    send,
    resend: () => send(otp.email),
    toPassword: () => toPassword(otp.email),
    verify,
    signIn,
    requestReset,
    savePassword,
    busy,
    failure,
    inputError,
    secondsToResend,
  };
}
