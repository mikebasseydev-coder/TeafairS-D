// One tab's frame (Spec B §10): its title and the empty state that says what
// arrives there. Lists are list and detail (two panes from 768 dp);
// dashboards and the read-only summary are a single column. Spec C and D
// replace each tab's body through its route.
import type { ReactNode } from "react";
import { ScrollView, View } from "react-native";
import { Button, Card, EmptyState, ListDetail, Text } from "@/shared/ui";
import { TAB_COPY } from "../services/tab-copy";
import type { AgentTab, ShellTab } from "../services/shells";

export type ShellTabScreenProps = {
  tab: ShellTab | AgentTab;
  /** The read-only summary's link to TeafairWeb, when the build knows its address. */
  onOpenWeb?: () => void;
};

function Title({ children }: { children: ReactNode }) {
  return (
    <Text variant="title" accessibilityRole="header" className="px-4 pb-2 pt-4">
      {children}
    </Text>
  );
}

export function ShellTabScreen({ tab, onOpenWeb }: ShellTabScreenProps) {
  const copy = TAB_COPY[tab];
  const testID = `tab-${tab}`;

  if (copy.layout === "list") {
    return (
      <View testID={testID} className="flex-1 bg-canvas">
        <ListDetail
          list={
            <View className="flex-1">
              <Title>{copy.title}</Title>
              <EmptyState title="Not here yet" message={`Coming in the next release: ${lowerFirst(copy.coming)}`} />
            </View>
          }
          detail={
            <View className="flex-1 items-center justify-center px-8">
              <Text color="muted" className="text-center">
                {copy.detail ?? "Select an item."}
              </Text>
            </View>
          }
        />
      </View>
    );
  }

  return (
    <ScrollView testID={testID} className="flex-1 bg-canvas" contentContainerStyle={{ paddingBottom: 24 }}>
      <View style={{ width: "100%", maxWidth: 720, alignSelf: "center" }}>
        <Title>{copy.title}</Title>
        {copy.layout === "summary" ? (
          <View className="px-4" style={{ gap: 16 }}>
            <Card>
              <Text variant="heading">{copy.coming}</Text>
              <Text color="muted">
                Brand administration, client service and reports are done in TeafairWeb. This app keeps your account, your PIN and your
                theme.
              </Text>
            </Card>
            {onOpenWeb ? <Button label="Open TeafairWeb" variant="secondary" onPress={onOpenWeb} testID="open-web" /> : null}
          </View>
        ) : (
          <EmptyState emblem title="Not here yet" message={`Coming in the next release: ${lowerFirst(copy.coming)}`} />
        )}
      </View>
    </ScrollView>
  );
}

const lowerFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
