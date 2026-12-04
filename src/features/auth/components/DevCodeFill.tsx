// Development only: fills the sign-in code from scripts/fake-resend.mjs, which
// `pnpm dev:redmi` runs and tunnels to the phone (adb reverse 8097). CodeStep
// requires this module behind `__DEV__`, which is false in every release
// bundle, so Metro drops it there; and it renders nothing unless the app talks
// to a Supabase stack on this machine, so a dev build pointed at a real
// project shows nothing either. It holds no key and calls no Supabase API.
import { useState } from "react";
import { View } from "react-native";
import { Button, Text } from "@/shared/ui";

const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost", "10.0.2.2"]);
const FAKE_RESEND_PORT = 8097;

/** The fake Resend's address, or null unless this is a dev build on a local stack. */
export function devFakeResendUrl(supabaseUrl: string | undefined = process.env.EXPO_PUBLIC_SUPABASE_URL): string | null {
  if (!__DEV__ || !supabaseUrl) return null;
  try {
    const { protocol, hostname } = new URL(supabaseUrl);
    if (protocol !== "http:" || !LOCAL_HOSTS.has(hostname)) return null;
    return `http://${hostname}:${FAKE_RESEND_PORT}`;
  } catch {
    return null;
  }
}

type Mail = { to: string[]; text?: string; at: number };

export function DevCodeFill({ email, onCode }: { email: string; onCode: (code: string) => void }) {
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const base = devFakeResendUrl();
  if (!base) return null;

  const fill = async () => {
    setBusy(true);
    setNote(null);
    try {
      const to = email.trim().toLowerCase();
      const res = await fetch(`${base}/__emails?to=${encodeURIComponent(to)}`);
      const mails = (await res.json()) as Mail[];
      const code = mails.filter((m) => m.to.includes(to)).at(-1)?.text?.match(/\b(\d{6})\b/)?.[1];
      if (code) onCode(code);
      else setNote("No code at the fake Resend for this address. Try `pnpm auth:otp --mint` on the computer.");
    } catch {
      setNote("Fake Resend unreachable. Is `pnpm dev:redmi` running?");
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={{ gap: 8 }} testID="sign-in-dev-fill">
      <Button label="Fill code (dev)" variant="secondary" onPress={() => void fill()} busy={busy} testID="sign-in-dev-fill-button" />
      {note ? <Text color="muted">{note}</Text> : null}
    </View>
  );
}
