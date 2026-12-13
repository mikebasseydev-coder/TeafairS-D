// The Account tab of the tenant-wide office roles (B8c, 2026-12-13): the
// logistics manager and the finance officer. Who you are here (name, role,
// brand), how you sign in (a password, never an emailed code), the PIN, and
// sign-out. No payout: these are salaried staff, not field earners. No phone
// or email is shown; the sign-in email stays in the account's own sheet.
import { ScrollView, View } from "react-native";
import { useSignOut } from "@/features/auth";
import { ROLE_LABEL, useActiveMembership } from "@/features/tenant";
import { Button, Card, Text, TileCaption } from "@/shared/ui";

export function StaffAccountScreen({ onChangePin, note, testID }: { onChangePin: () => void; note?: string; testID?: string }) {
  const m = useActiveMembership();
  const out = useSignOut();
  return (
    <ScrollView className="flex-1 bg-canvas" contentContainerStyle={{ padding: 16, paddingBottom: 24, gap: 16 }} testID={testID ?? "staff-account"}>
      <Text variant="title">Account</Text>
      <Card>
        <View style={{ gap: 4 }}>
          <Text variant="heading" testID="staff-account-role">
            {m ? ROLE_LABEL[m.role] : "—"}
          </Text>
          {m ? <TileCaption testID="staff-account-tenant">{m.name}</TileCaption> : null}
          {note ? <TileCaption testID="staff-account-note">{note}</TileCaption> : null}
        </View>
      </Card>
      <Card>
        <View style={{ gap: 8 }}>
          <Text variant="body">Sign-in</Text>
          <TileCaption>You sign in with your email and password. A forgotten password is reset from the sign-in screen with an emailed code.</TileCaption>
          <Button label="Change PIN" variant="secondary" onPress={onChangePin} testID="staff-account-pin" />
          <Button label="Sign out" variant="secondary" onPress={() => void out.signOut()} busy={out.busy} testID="staff-account-sign-out" />
        </View>
      </Card>
    </ScrollView>
  );
}
