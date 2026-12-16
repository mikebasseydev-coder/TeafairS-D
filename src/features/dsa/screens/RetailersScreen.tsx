// Retailers (B9): the DSA (or DSM) registers premise retailers in their
// territory, pairs each with nearby verified shop owners for shop pickups,
// and unpairs with a reason. Online only, a fresh key per try. A DSM names
// which of their DSAs supervises a new retailer. At 360 dp the form and the
// cards stack; the form ends above the keyboard.
import { useState } from "react";
import { View } from "react-native";
import { Badge, Banner, Button, Card, ChoiceButtons, EmptyState, Field, KeyboardAwareScroll, SectionHead, SkeletonList, Text, TileCaption } from "@/shared/ui";
import { useDsaWorkspace } from "../hooks/use-dsa-workspace";
import {
  EMPTY_REGISTER,
  KIND_LABELS,
  PREMISE_KINDS,
  dsaRefusal,
  registerRefusal,
  shopsToPair,
  type DsaWorkspace,
  type PremiseRetailer,
  type RegisterDraft,
} from "../services/dsa-reply";
import { pairShop, registerRetailer, unpairShop } from "../services/dsa-service";

type Note = { tone: "success" | "danger"; words: string };

function RegisterForm({ w, offline, onDone }: { w: DsaWorkspace; offline: boolean; onDone: () => void }) {
  const [d, setD] = useState<RegisterDraft>(EMPTY_REGISTER);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Note | null>(null);
  const why = registerRefusal(d, w.role);
  const set = (k: keyof RegisterDraft) => (v: string) => setD((s) => ({ ...s, [k]: v }));
  const onSend = async () => {
    if (why) return;
    setBusy(true);
    const r = await registerRetailer(d);
    setBusy(false);
    if (r.ok) {
      setD(EMPTY_REGISTER);
      setNote({ tone: "success", words: "Registered. The retailer signs in with this email: “Sign in with password”, then “Set or reset password” for the emailed code. Then they accept the invitation and choose a PIN." });
      onDone();
    } else setNote({ tone: "danger", words: dsaRefusal(r.error) });
  };
  return (
    <Card testID="dsa-register">
      <View style={{ gap: 12 }}>
        <Text variant="heading">Register a retailer</Text>
        <Field
          label="Retailer's email"
          hint="They sign in with it. New to Teafair? We create their account; they set a password with the emailed code."
          value={d.contact}
          onChangeText={set("contact")}
          autoCapitalize="none"
          keyboardType="email-address"
          testID="dsa-register-contact"
        />
        <Field label="Premise name" value={d.premiseName} onChangeText={set("premiseName")} maxLength={120} testID="dsa-register-name" />
        <ChoiceButtons
          options={PREMISE_KINDS.map((k) => ({ key: k, label: KIND_LABELS[k] }))}
          value={d.kind}
          onChange={(k) => setD((s) => ({ ...s, kind: k }))}
          label="Kind of premise"
          testIDPrefix="dsa-register-kind"
          direction="strip"
        />
        <Field label="Address" value={d.address} onChangeText={set("address")} maxLength={300} testID="dsa-register-address" />
        {w.role === "DSM" ? (
          <ChoiceButtons
            options={w.dsas.map((a) => ({ key: a.tenant_user_id, label: a.name ?? "A DSA", sublabel: a.territory ?? undefined }))}
            value={d.dsaMemberId}
            onChange={(k) => setD((s) => ({ ...s, dsaMemberId: k }))}
            label="Supervising DSA"
            testIDPrefix="dsa-register-dsa"
            direction="column"
          />
        ) : null}
        {why && d.contact ? <TileCaption testID="dsa-register-why">{why}</TileCaption> : null}
        <Button label="Register" icon="plus" onPress={() => void onSend()} busy={busy} disabled={offline || busy || !!why} testID="dsa-register-send" />
        {note ? <Banner tone={note.tone} title={note.words} testID="dsa-register-note" /> : null}
      </View>
    </Card>
  );
}

function RetailerCard({ w, r, offline, onChanged }: { w: DsaWorkspace; r: PremiseRetailer; offline: boolean; onChanged: () => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<Note | null>(null);
  const [ending, setEnding] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const options = shopsToPair(w, r);
  const run = async (key: string, work: () => Promise<{ ok: boolean; error?: Parameters<typeof dsaRefusal>[0] }>, done: string) => {
    setBusy(key);
    const res = await work();
    setBusy(null);
    setNote(res.ok ? { tone: "success", words: done } : { tone: "danger", words: dsaRefusal(res.error!) });
    if (res.ok) {
      setEnding(null);
      setReason("");
      onChanged();
    }
  };
  return (
    <Card testID={`dsa-retailer-${r.tenant_user_id}`}>
      <View style={{ gap: 8 }}>
        <View className="flex-row flex-wrap items-center justify-between" style={{ gap: 8 }}>
          <Text variant="heading">{r.premise_name}</Text>
          <Badge tone={r.member_status === "ACTIVE" ? "success" : "warning"} label={r.member_status === "ACTIVE" ? "Active" : "Invited"} />
        </View>
        <TileCaption>
          {r.retailer_name ?? "Retailer"} · {KIND_LABELS[r.premise_kind]} · {r.address}
        </TileCaption>
        {w.role === "DSM" ? <TileCaption>Supervised by {r.dsa_name ?? "a DSA"}</TileCaption> : null}
        <SectionHead title="Paired shops" count={r.pairings.length} />
        {r.pairings.length === 0 ? <TileCaption>No shop yet: pair one for shop pickups.</TileCaption> : null}
        {r.pairings.map((p) => (
          <View key={p.pairing_id} style={{ gap: 6 }} testID={`dsa-pairing-${p.pairing_id}`}>
            <View className="flex-row flex-wrap items-center justify-between" style={{ gap: 8 }}>
              <Text variant="body">{p.shop_name}</Text>
              {ending !== p.pairing_id ? (
                <Button label="Unpair" variant="secondary" onPress={() => setEnding(p.pairing_id)} disabled={offline || !!busy} testID={`dsa-unpair-${p.pairing_id}`} />
              ) : null}
            </View>
            {ending === p.pairing_id ? (
              <>
                <Field label="Why unpair?" hint="10 to 300 characters" value={reason} onChangeText={setReason} maxLength={300} testID={`dsa-unpair-reason-${p.pairing_id}`} />
                <Button
                  label="Confirm unpair"
                  onPress={() => void run(p.pairing_id, () => unpairShop(p.pairing_id, reason), `${p.shop_name} unpaired.`)}
                  busy={busy === p.pairing_id}
                  disabled={offline || !!busy || reason.trim().length < 10}
                  testID={`dsa-unpair-confirm-${p.pairing_id}`}
                />
              </>
            ) : null}
          </View>
        ))}
        {options.length > 0 ? (
          <View style={{ gap: 6 }}>
            <TileCaption>Pair with a verified shop owner nearby</TileCaption>
            {options.slice(0, 8).map((s) => (
              <Button
                key={s.shop_id}
                label={`Pair ${s.shop_name}`}
                variant="secondary"
                onPress={() => void run(s.shop_id, () => pairShop(r.tenant_user_id, s.shop_id), `Paired with ${s.shop_name}.`)}
                busy={busy === s.shop_id}
                disabled={offline || !!busy}
                testID={`dsa-pair-${r.tenant_user_id}-${s.shop_id}`}
              />
            ))}
          </View>
        ) : null}
        {note ? <Banner tone={note.tone} title={note.words} testID={`dsa-retailer-note-${r.tenant_user_id}`} /> : null}
      </View>
    </Card>
  );
}

export function RetailersScreen({ testID }: { testID?: string }) {
  const live = useDsaWorkspace();
  const w = live.view;
  return (
    <View className="flex-1 bg-canvas">
      <KeyboardAwareScroll contentContainerStyle={{ padding: 16, gap: 16 }} paddingBottom={24} revealBelow={120} testID={testID ?? "dsa-retailers"}>
        <View style={{ gap: 4 }}>
          <Text variant="title">Retailers</Text>
          <TileCaption>Premise retailers hold no stock: pair each with a nearby shop for pickups.</TileCaption>
        </View>
        {live.offline ? <Banner tone="warning" title="Unavailable offline" message="Registering and pairing need a connection." /> : null}
        {live.error && !live.offline ? (
          <Banner tone="danger" title={dsaRefusal(live.error)} action={{ label: "Try again", onPress: live.refresh }} testID="dsa-retailers-error" />
        ) : null}
        {live.loading && !w ? <SkeletonList rows={3} /> : null}
        {w ? (
          <>
            <View style={{ gap: 8 }} testID="dsa-retailer-list">
              <SectionHead title="Your retailers" count={w.retailers.length} />
              {w.retailers.length === 0 ? (
                <EmptyState title="No retailers yet" message="Register a premise retailer below." testID="dsa-retailers-empty" />
              ) : (
                w.retailers.map((r) => <RetailerCard key={r.tenant_user_id} w={w} r={r} offline={live.offline} onChanged={live.refresh} />)
              )}
            </View>
            <RegisterForm w={w} offline={live.offline} onDone={live.refresh} />
          </>
        ) : null}
      </KeyboardAwareScroll>
    </View>
  );
}
