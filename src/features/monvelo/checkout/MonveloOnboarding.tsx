// Monvelo onboarding on demand, inside the cart's Monvelo panel (user ruling
// 2026-12-08). A shop that has not consented is no longer refused: the shop
// owner ticks the MV-SHARE wording here (OWNER_CONSENT), or a field rep sends
// the owner a code by email and types in the code the owner reads out
// (OWNER_CODE, the monvelo-shop-consent gateway). Both are online only, with a
// fresh key per attempt (Spec B §8), and neither shows the owner's address
// beyond the masked one the gateway returns. Once consented, the panel reads
// again and the order can be placed.
import { useCallback, useState } from "react";
import { View } from "react-native";
import type { AppError, Result } from "@/shared/network/errors";
import { Banner, Button, ChoiceButtons, Field, Text, type ChoiceOption } from "@/shared/ui";
import type { Onboarding } from "./checkout-reply";
import { consentForMyShop, enrolWithOwnerCode, sendOwnerConsentCode, type ConsentCodeSent } from "./checkout-service";

/** MV-SHARE-2026-10, as the owner reads it before ticking (A6 §4.1). */
export const CONSENT_WORDS =
  "I agree that Teafair may share my shop's name, shop code, location and area with registered Monvelo partners, so they can fund my stock. I can withdraw this at any time.";

export type OnboardingActions = {
  consent: (shopId: string, areaId: string, version: string) => Promise<Result<{ enrolled: boolean }>>;
  send: (shopId: string, areaId: string) => Promise<Result<ConsentCodeSent>>;
  enrol: (challengeId: string, code: string) => Promise<Result<{ enrolled: boolean }>>;
};

const LIVE: OnboardingActions = { consent: consentForMyShop, send: sendOwnerConsentCode, enrol: enrolWithOwnerCode };

function words(e: AppError): string {
  if (e.code === "NETWORK") return "No connection. Consent needs a signal; try again when online.";
  return e.message;
}

export type MonveloOnboardingProps = {
  shopId: string;
  onboarding: Onboarding;
  /** What still stops today's request once the consent is in (the cutoff, the supply day), or null. */
  after?: string | null;
  /** Choose the area (with several in the shop's territory); the panel reads again. */
  onArea: (areaId: string) => void;
  /** Consent is in: the panel reads again. */
  onDone: () => void;
  actions?: OnboardingActions;
  testID?: string;
};

export function MonveloOnboarding({ shopId, onboarding: ob, after = null, onArea, onDone, actions = LIVE, testID = "monvelo-onboarding" }: MonveloOnboardingProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<ConsentCodeSent | null>(null);
  const [code, setCode] = useState("");
  const area = ob.area_id;
  const owner = ob.mode === "OWNER_CONSENT";

  const run = useCallback(
    async <T,>(call: () => Promise<Result<T>>, then: (data: T) => void) => {
      setBusy(true);
      setError(null);
      const r = await call();
      setBusy(false);
      if (r.ok) then(r.data);
      else setError(words(r.error));
    },
    [],
  );

  const areaOptions: ChoiceOption<string>[] = ob.areas.map((a) => ({ key: a.id, label: a.name }));
  return (
    <View className="rounded-lg border-2 border-focus bg-highlight" style={{ padding: 12, gap: 12 }} testID={testID}>
      <Text variant="label">{owner ? "First, your Monvelo consent" : "First, the owner's Monvelo consent"}</Text>
      {ob.areas.length > 1 ? (
        <View style={{ gap: 6 }}>
          <Text variant="caption" color="muted">
            {owner ? "Which area is your shop in?" : "Which area is the shop in?"}
          </Text>
          <ChoiceButtons options={areaOptions} value={area} onChange={onArea} label="Monvelo area" testIDPrefix="monvelo-area" direction="strip" />
        </View>
      ) : null}

      {!area ? null : owner ? (
        <>
          <Text variant="body" testID={`${testID}-words`}>
            {CONSENT_WORDS}
          </Text>
          <Button
            label="I agree. Use Monvelo for my shop"
            onPress={() => void run(() => actions.consent(shopId, area, ob.consent_version), onDone)}
            busy={busy}
            testID={`${testID}-agree`}
          />
        </>
      ) : sent == null ? (
        <>
          <Text variant="caption" color="muted">
            The shop owner gets a 6-digit code at their verified email. Ask them to read it out, then type it here.
          </Text>
          <Button
            label="Email the owner a code"
            variant="secondary"
            onPress={() => void run(() => actions.send(shopId, area), setSent)}
            busy={busy}
            testID={`${testID}-send`}
          />
        </>
      ) : (
        <>
          <Text variant="caption" color="muted" testID={`${testID}-sent`}>
            {`Code sent to ${sent.destination}.`}
          </Text>
          <Field
            label="The owner's code"
            value={code}
            onChangeText={(t) => setCode(t.replace(/\D/g, "").slice(0, 6))}
            keyboardType="number-pad"
            maxLength={6}
            testID={`${testID}-code`}
          />
          <Button
            label="Enrol the shop"
            onPress={() => void run(() => actions.enrol(sent.challenge_id, code), onDone)}
            disabled={code.length !== 6}
            busy={busy}
            testID={`${testID}-enrol`}
          />
          <Button
            label="Send a new code"
            variant="secondary"
            onPress={() => {
              setCode("");
              void run(() => actions.send(shopId, area), setSent);
            }}
            disabled={busy}
            testID={`${testID}-resend`}
          />
        </>
      )}
      {after ? (
        <Text variant="caption" color="muted" testID={`${testID}-after`}>
          {`The consent can be given now. This order still cannot use Monvelo: ${after}.`}
        </Text>
      ) : null}
      {error ? <Banner tone="danger" title={error} testID={`${testID}-error`} /> : null}
    </View>
  );
}
