// The manager's Account (B6, 2026-12-05), after the user's Account and User
// Profile samples in the Deliveries/B4 design language (82dcf02): one display
// title, an identity card, the Field Manager Credential, the three-up
// footprint, and grouped actions. Pure: the live screen and the gallery hand
// it everything. Role, scope and limits are read-only; the display name and
// the theme are the only things a person changes here.
import type { ReactNode } from "react";
import { Pressable, ScrollView, View } from "react-native";
import type { AppError } from "@/shared/network/errors";

/** On a tablet one readable column, centred, never stretched to the screen edge. */
const CONTENT_MAX = 720;
import { lagosTime } from "@/shared/format";
import { ROLE_LABEL } from "@/features/tenant";
import type { ThemeName } from "@/shared/tokens";
import {
  ActionGroup,
  ActionRow,
  Avatar,
  Badge,
  Banner,
  Button,
  Card,
  Field,
  Glyph,
  ScreenHeader,
  SectionHead,
  SkeletonList,
  StatCell,
  StatStrip,
  Text,
  PillButton,
  ThemeChoice,
  queueWords,
  useTheme,
  type HeaderPill,
} from "@/shared/ui";
import { memberSince, scopeWords, shopsNote, teamNote, type ManagerAccount } from "../services/account-reply";

export type NameEdit = {
  editing: boolean;
  draft: string;
  saving: boolean;
  /** The refusal or the database's words for the last try. */
  note: string | null;
};

export type AccountViewProps = {
  account: ManagerAccount | null;
  error: AppError | null;
  loading: boolean;
  offline: boolean;
  /** When the account was last read from the server (the credential's "verified" time). */
  receivedAt: number | null;
  /** "Live", "Preview data". */
  status?: HeaderPill;
  /** Monvelo's count, composed in src/app (A6 §15). */
  decisions: ReactNode;
  queue: { pending: number; attention: number };
  theme: { choice: ThemeName | null; roleDefault: ThemeName; onChoose: (t: ThemeName | null) => void };
  name: NameEdit;
  onEditName: () => void;
  onDraftName: (s: string) => void;
  onSaveName: () => void;
  onCancelName: () => void;
  onSwitch?: () => void;
  onOpenInbox: () => void;
  onOpenPortfolio: () => void;
  onOpenQueue: () => void;
  onChangePin: () => void;
  onSignOut: () => void;
  signingOut?: boolean;
  onOpenGallery?: () => void;
  /** B8b: Payout & verification. */
  onOpenPayout?: () => void;
  onOpenTraining?: () => void;
  onRefresh: () => void;
  onBack?: () => void;
  safeTop?: number;
  safeBottom?: number;
  testID?: string;
};

function IdentityCard({ a, p }: { a: ManagerAccount; p: AccountViewProps }) {
  const { colors, metrics } = useTheme();
  const touch = Math.max(48, metrics.minTouch);
  return (
    <Card testID="account-identity">
      <View style={{ gap: 12 }}>
        <View className="flex-row items-center" style={{ gap: 12 }}>
          <Avatar name={a.person.full_name} email={a.person.email} size={56} testID="account-avatar" />
          <View className="flex-1" style={{ gap: 2 }}>
            <Text variant="heading" testID="account-name">
              {a.person.full_name || "Your name"}
            </Text>
            {a.person.email ? (
              <Text variant="caption" color="muted" testID="account-email">
                {a.person.email}
              </Text>
            ) : null}
          </View>
          {p.name.editing ? null : (
            // the pen with its word under it (Redmi report 2026-12-06): one target, at least 48 dp
            <Pressable
              onPress={p.onEditName}
              accessibilityRole="button"
              accessibilityLabel="Edit name"
              className="items-center justify-center"
              style={{ minWidth: touch, minHeight: touch, gap: 2 }}
              testID="account-name-edit-open"
            >
              <View className="items-center justify-center rounded-full border border-control bg-surface" style={{ width: 36, height: 36 }}>
                <Glyph name="pen" size={16} color={colors.ink} />
              </View>
              <Text variant="caption" className="font-semibold">
                Edit
              </Text>
            </Pressable>
          )}
        </View>
        {/* one row at 360 dp (Redmi report 2026-12-06): the role pill and the tenant pill side by side, never wrapped */}
        <View className="flex-row items-center" style={{ gap: 8, flexWrap: "nowrap" }} testID="account-pills">
          <View style={{ flexShrink: 0 }}>
            <Badge tone="brand" label={a.role} testID="account-role-pill" />
          </View>
          {p.onSwitch ? (
            // the tenant pill is the switch: one control, never a second full-width button
            <PillButton label={a.tenant.code} icon="sync" accessibilityLabel={`${a.tenant.code}. Switch tenant`} onPress={p.onSwitch} testID="account-switch" />
          ) : (
            <View style={{ flexShrink: 0 }}>
              <Badge tone="neutral" label={a.tenant.code} testID="account-tenant-pill" />
            </View>
          )}
        </View>
        <View className="flex-row items-center" style={{ gap: 8 }}>
          <Glyph name="pin" size={16} color={colors["ink-muted"]} />
          <Text variant="caption" color="muted" style={{ flexShrink: 1 }} testID="account-scope">
            {ROLE_LABEL[a.role]} · {scopeWords(a.scope)}
          </Text>
        </View>
        {p.name.editing ? (
          <View style={{ gap: 8 }} testID="account-name-edit">
            <Field
              label="Display name"
              hint="How your team and shop owners see you. Your role and scope stay as Teafair set them."
              value={p.name.draft}
              onChangeText={p.onDraftName}
              autoCapitalize="words"
              maxLength={80}
              editable={!p.name.saving}
              error={p.name.note ?? undefined}
              testID="account-name-field"
            />
            <View className="flex-row flex-wrap" style={{ gap: 8 }}>
              <View style={{ flexGrow: 1, flexBasis: 120 }}>
                <Button label="Save name" onPress={p.onSaveName} busy={p.name.saving} disabled={p.offline} testID="account-name-save" />
              </View>
              <View style={{ flexGrow: 1, flexBasis: 120 }}>
                <Button label="Cancel" variant="secondary" onPress={p.onCancelName} disabled={p.name.saving} testID="account-name-cancel" />
              </View>
            </View>
            {p.offline ? <Text variant="caption" color="muted">Needs a connection: a name change is never queued.</Text> : null}
          </View>
        ) : null}
      </View>
    </Card>
  );
}

/** The on-site credential: what a shop owner or POS agent is shown. Verified only by a live read. */
function Credential({ a, p }: { a: ManagerAccount; p: AccountViewProps }) {
  const { colors } = useTheme();
  const verified = !p.offline && p.receivedAt !== null;
  return (
    <View style={{ gap: 8 }}>
      <View
        className="rounded-lg bg-action-strong"
        style={{ padding: 16, gap: 8 }}
        accessible
        accessibilityLabel={`Field manager credential. ${a.person.full_name}, ${ROLE_LABEL[a.role]}, ${a.tenant.name}, ${scopeWords(a.scope)}. ${
          verified ? `Verified live at ${lagosTime(new Date(p.receivedAt!).toISOString())}` : "Not verified while offline"
        }.`}
        testID="account-credential"
      >
        <View className="flex-row items-center justify-between" style={{ gap: 8 }}>
          <Text variant="caption" color="on-action-strong" className="font-semibold" style={{ letterSpacing: 1 }}>
            FIELD MANAGER CREDENTIAL
          </Text>
          <Glyph name="shield" size={22} color={colors["on-action-strong"]} />
        </View>
        <Text variant="title" color="on-action-strong" testID="credential-name">
          {a.person.full_name || "Name not set"}
        </Text>
        <Text variant="label" color="on-action-strong">
          {ROLE_LABEL[a.role]} ({a.role}) · {a.tenant.name}
        </Text>
        <Text variant="caption" color="on-action-strong">
          {scopeWords(a.scope)}
          {memberSince(a.member_since) ? ` · ${memberSince(a.member_since)}` : ""}
        </Text>
        <View className="flex-row items-center" style={{ gap: 8, paddingTop: 4 }} testID="credential-verified">
          <Glyph name={verified ? "check" : "sync"} size={16} color={colors["on-action-strong"]} />
          <Text variant="caption" color="on-action-strong" className="font-semibold">
            {verified ? `Verified live by Teafair at ${lagosTime(new Date(p.receivedAt!).toISOString())}` : "Not verified: connect to verify"}
          </Text>
        </View>
      </View>
      <Text variant="caption" color="muted">
        Show this to shop owners and POS agents. Your role, scope and approval limits are set by Teafair and cannot be changed here.
      </Text>
    </View>
  );
}

export function AccountView(p: AccountViewProps) {
  const a = p.account;
  const q = queueWords(p.queue.pending, p.queue.attention);
  const queueBadge = p.queue.attention
    ? { tone: "danger" as const, label: q.attention! }
    : p.queue.pending
      ? { tone: "warning" as const, label: q.pending! }
      : { tone: "success" as const, label: "All sent" };
  const pills: HeaderPill[] = [
    p.status ?? (p.offline ? { tone: "neutral", label: "Offline", testID: "account-status" } : { tone: "success", label: "Live", testID: "account-status" }),
  ];
  return (
    <ScrollView
      className="flex-1 bg-canvas"
      contentContainerStyle={{ padding: 16, paddingTop: (p.safeTop ?? 0) + 16, paddingBottom: (p.safeBottom ?? 0) + 24, gap: 16, width: "100%", maxWidth: CONTENT_MAX, alignSelf: "center" }}
      keyboardShouldPersistTaps="handled"
      testID={p.testID ?? "account"}
    >
      {p.onBack ? (
        <View className="flex-row">
          <Button label="Back" icon="back" variant="secondary" onPress={p.onBack} testID="account-back" />
        </View>
      ) : null}
      <ScreenHeader title="Account" pills={pills} subtitle="Your profile, your ground and your device" testID="account-head" />

      {p.offline ? (
        <Banner tone="warning" title="Unavailable offline" message="Your figures come back when this phone reconnects. Writes you make wait in the queue." testID="account-offline" />
      ) : null}
      {p.error && !p.offline ? (
        <Banner tone="danger" title={p.error.message} action={{ label: "Try again", onPress: p.onRefresh }} testID="account-error" />
      ) : null}
      {p.loading && !a ? <SkeletonList rows={3} testID="account-loading" /> : null}

      {a ? (
        <>
          <IdentityCard a={a} p={p} />
          <Credential a={a} p={p} />
          <View style={{ gap: 8 }} testID="account-footprint">
            <SectionHead title="Your footprint" note={scopeWords(a.scope)} testID="account-footprint-head" />
            <StatStrip>
              <StatCell label="Shops & POS" value={String(a.footprint.shops + a.footprint.pos_agents)} note={shopsNote(a)} testID="stat-shops" />
              {p.decisions}
              <StatCell label={a.role === "ASA" ? "Your reps" : "Team"} value={String(a.footprint.team.active)} note={teamNote(a)} testID="stat-team" />
            </StatStrip>
          </View>
        </>
      ) : null}

      <ActionGroup title="Work" testID="account-work">
        <ActionRow
          icon="grid"
          title={a?.role === "ASA" ? "Today and portfolio" : "Territory and portfolio"}
          subtitle={a ? scopeWords(a.scope) : "Your summary"}
          onPress={p.onOpenPortfolio}
          testID="account-portfolio"
        />
        {p.onOpenPayout ? (
          <ActionRow icon="shield" title="Payout & verification" subtitle="Phone, BVN and bank for your transfers" onPress={p.onOpenPayout} testID="account-payout" />
        ) : null}
        <ActionRow
          icon="bell"
          tone={a?.inbox.unread ? "strong" : "muted"}
          title="Action inbox"
          subtitle={a ? (a.inbox.unread ? "Holds, deliveries and tickets waiting" : "All caught up") : "Holds, deliveries and tickets"}
          count={a?.inbox.unread}
          countLabel={a ? `${a.inbox.unread} unread` : undefined}
          onPress={p.onOpenInbox}
          testID="account-inbox"
        />
        {p.onOpenTraining ? (
          <ActionRow icon="check" title="Training guide & sandbox" subtitle="Your chain, your steps, and safe practice" onPress={p.onOpenTraining} testID="account-training" />
        ) : null}
      </ActionGroup>

      <ActionGroup title="This phone" testID="account-device">
        <ActionRow icon="sync" title="Offline queue" subtitle="Writes waiting for a connection" badge={queueBadge} onPress={p.onOpenQueue} testID="account-queue" />
        <ActionRow icon="sun" title="Theme" subtitle="Daylight is for bright sun" testID="account-theme">
          <ThemeChoice choice={p.theme.choice} roleDefault={p.theme.roleDefault} onChoose={p.theme.onChoose} showLabel={false} />
        </ActionRow>
        <ActionRow icon="key" title="Change PIN" subtitle={a ? `Your ${a.tenant.code} PIN` : "This tenant's PIN"} onPress={p.onChangePin} testID="account-change-pin" />
        {p.onOpenGallery ? <ActionRow icon="grid" title="Open gallery" subtitle="Development builds only" onPress={p.onOpenGallery} testID="account-gallery" /> : null}
      </ActionGroup>

      <ActionGroup testID="account-session">
        <ActionRow icon="exit" tone="danger" title={p.signingOut ? "Signing out…" : "Sign out"} onPress={p.onSignOut} disabled={p.signingOut} testID="sign-out" />
      </ActionGroup>
    </ScrollView>
  );
}
