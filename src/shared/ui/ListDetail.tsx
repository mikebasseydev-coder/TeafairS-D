// A list and its detail (Spec B §3, §11 B3): one column on a phone, where the
// detail is its own screen; from 768 dp the two sit side by side, the list at
// a fixed reading width and the detail taking the rest.
import type { ReactNode } from "react";
import { useWindowDimensions, View } from "react-native";

export const TWO_PANE_MIN_WIDTH = 768;
const LIST_PANE_WIDTH = 360;

export const isTwoPane = (width: number) => width >= TWO_PANE_MIN_WIDTH;

export type ListDetailProps = { list: ReactNode; detail: ReactNode; testID?: string };

export function ListDetail({ list, detail, testID }: ListDetailProps) {
  const { width } = useWindowDimensions();
  if (!isTwoPane(width)) {
    return (
      <View testID={testID} className="flex-1">
        <View testID="list-pane" className="flex-1">
          {list}
        </View>
      </View>
    );
  }
  return (
    <View testID={testID} className="flex-1 flex-row">
      <View testID="list-pane" className="border-r border-hairline" style={{ width: LIST_PANE_WIDTH }}>
        {list}
      </View>
      <View testID="detail-pane" className="flex-1">
        {detail}
      </View>
    </View>
  );
}
