// A person's initials in a disc (B6). No photo yet: a picture needs
// expo-image-picker and a rebuild, which waits with the delivery photo proof.
import { View } from "react-native";
import { Text } from "./Text";

/** Up to two initials from a name, else from the email's first letter; "?" when there is neither. */
export function initialsOf(name: string | null | undefined, email?: string | null): string {
  const words = (name ?? "").trim().split(/\s+/).filter((w) => /\p{L}/u.test(w));
  if (words.length >= 2) return (first(words[0]) + first(words[words.length - 1])).toUpperCase();
  if (words.length === 1) return first(words[0]).toUpperCase();
  const e = (email ?? "").trim();
  return e ? first(e).toUpperCase() : "?";
}

function first(s: string): string {
  return Array.from(s.match(/\p{L}/u)?.[0] ?? s)[0] ?? "";
}

export function Avatar({ name, email, size = 56, testID }: { name: string | null | undefined; email?: string | null; size?: number; testID?: string }) {
  return (
    <View
      className="items-center justify-center rounded-full bg-action-strong"
      style={{ width: size, height: size }}
      accessibilityRole="image"
      accessibilityLabel={name ? `${name}'s initials` : "Initials"}
      testID={testID}
    >
      <Text variant={size >= 56 ? "title" : "label"} color="on-action-strong" style={{ includeFontPadding: false }}>
        {initialsOf(name, email)}
      </Text>
    </View>
  );
}
