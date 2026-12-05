// Bento Grid (Spec B §4.1): 1x1, 2x1 and 2x2 tiles; 2 columns on a phone, 4
// from 768 px; gaps of 12; surface fills with a hairline, never shadows.
// Each tile is isolated: it owns its loading, error and empty states, and a
// render error inside one tile is caught there, so its neighbours render.
// Rows keep BENTO_ROW_HEIGHT as their minimum and grow when a tile's content
// needs more (fitRows), so nothing is clipped on a 360 dp phone.
//
// The 2026-12-04 design (from Deliveries): a tile's head is its title, an
// optional round count chip and a muted note on the right; a 4 dp tone bar
// along the top marks state where it matters, always beside words that say
// the same (amber "Unavailable offline", red "Could not load", or the tone a
// screen passes for its figure: amber holds, red overdue, green on route).
import { Children, Component, createContext, isValidElement, useCallback, useContext, useState, type ReactElement, type ReactNode } from "react";
import { Pressable, View, useWindowDimensions, type LayoutChangeEvent } from "react-native";
import { fitRows, layoutBento, tileAccent, type BentoSpan } from "./bento-layout";
import type { SemanticTone } from "@/shared/tokens";
import { Badge } from "./Badge";
import { CARD_ACCENT_HEIGHT, accentClass } from "./Card";
import { CountChip } from "./SectionHead";
import { SkeletonTile, type SkeletonVariant } from "./Skeleton";
import { BENTO_GAP, BENTO_ROW_HEIGHT, bentoColumns } from "./sizes";
import { Text } from "./Text";
import { ToneIcon } from "./ToneIcon";
import { webData } from "./web-data";

/** A tile's fetch state, decided explicitly, never by `data == null` (Spec B §4.3). */
export type TileState =
  | { status: "loading"; hasData: boolean }
  | { status: "ready" }
  | { status: "empty"; message: string }
  | { status: "error"; message: string }
  /** The device is offline: no figure shows, and the tile says so (never a cached figure). */
  | { status: "offline" };

export const OFFLINE_WORDS = "Unavailable offline";

export type BentoTileProps = {
  title: string;
  span?: BentoSpan;
  state: TileState;
  onRetry?: () => void;
  skeleton?: SkeletonVariant;
  /** A round count beside the title (a list's items), shown only with the figures. */
  count?: number;
  /** A short muted note on the right of the head ("15 min to decide", "cached 60 s"). */
  note?: string;
  /** The tone bar for the figure (ready tiles only); offline and errors set their own. */
  accent?: SemanticTone;
  children?: ReactNode;
  testID?: string;
};

/** A tile's own error, compact enough for a 1x1 tile: words, the danger icon, and Retry. */
function TileError({ message, onRetry }: { message?: string; onRetry?: () => void }) {
  return (
    <View accessibilityRole="alert" style={{ gap: 4 }}>
      <View className="flex-row items-center" style={{ gap: 6 }}>
        <ToneIcon tone="danger" size={16} />
        <Text variant="label" className="text-tone-danger">
          Could not load
        </Text>
      </View>
      {message ? (
        <Text variant="caption" numberOfLines={2}>
          {message}
        </Text>
      ) : null}
      {onRetry ? (
        <Pressable accessibilityRole="button" accessibilityLabel="Retry" onPress={onRetry} hitSlop={8} className="self-start py-1">
          <Text variant="label" className="underline">
            Retry
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

class TileBoundary extends Component<{ children: ReactNode; onRetry?: () => void; onFailed?: (failed: boolean) => void }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    // the tile draws its red bar, as for any tile that could not load
    this.props.onFailed?.(true);
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <TileError
        onRetry={() => {
          this.setState({ failed: false });
          this.props.onFailed?.(false);
          this.props.onRetry?.();
        }}
      />
    );
  }
}

/**
 * Added to the content's height: the tile's padding (p-4) and hairline
 * border, plus 4 dp of slack below the last line, because Android rounds
 * text to device pixels and drew the ninth "Open requests" row past the
 * measured box (Redmi 14C, 2026-12-03).
 */
const TILE_CHROME = 16 * 2 + 1 * 2 + 4;

/** Set by BentoGrid on each slot: the tile reports the height its content needs. */
const NeedContext = createContext<((height: number) => void) | null>(null);

export function BentoTile({ title, span = "1x1", state, onRetry, skeleton = "pulse", count, note, accent, children, testID }: BentoTileProps) {
  let body: ReactNode;
  const [crashed, setCrashed] = useState(false);
  const figures = state.status === "ready" || (state.status === "loading" && state.hasData);
  const bar: SemanticTone | undefined = crashed && state.status === "ready" ? "danger" : tileAccent(state.status, state.status === "loading" && state.hasData, accent);
  if (state.status === "offline") {
    body = <Badge tone="warning" label={OFFLINE_WORDS} testID={testID ? `${testID}-offline` : undefined} />;
  } else if (state.status === "loading" && !state.hasData) {
    body = <SkeletonTile variant={skeleton} rows={span === "2x2" ? 2 : 1} />;
  } else if (state.status === "error") {
    body = <TileError message={state.message} onRetry={onRetry} />;
  } else if (state.status === "empty") {
    body = (
      <Text variant="body" color="muted">
        {state.message}
      </Text>
    );
  } else {
    body = (
      <TileBoundary onRetry={onRetry} onFailed={setCrashed}>
        {children}
      </TileBoundary>
    );
  }
  const report = useContext(NeedContext);
  const onLayout = report ? (e: LayoutChangeEvent) => report(e.nativeEvent.layout.height + TILE_CHROME) : undefined;
  return (
    <View testID={testID} {...webData({ span, status: state.status })} className="flex-1 overflow-hidden rounded-lg border border-hairline bg-surface p-4">
      {bar ? (
        <View
          className={accentClass(bar)}
          style={{ position: "absolute", top: 0, left: 0, right: 0, height: CARD_ACCENT_HEIGHT }}
          testID={testID ? `${testID}-accent` : undefined}
          {...webData({ tone: bar })}
        />
      ) : null}
      {/* The content at its natural height: never grown to the slot, or the
          measure would include the row it sets (on Android that fed back and
          the Open exposure tile kept growing). Never shrunk either. */}
      <View onLayout={onLayout} style={{ gap: 8, flexShrink: 0 }}>
        {/* the whole title, on as many lines as it takes (Redmi 14C, 360 dp) */}
        <View className="flex-row flex-wrap items-center justify-between" style={{ gap: 6, rowGap: 2 }}>
          <View className="flex-row items-center" style={{ gap: 8, flexShrink: 1 }}>
            <Text variant="label" className="shrink font-semibold" testID={testID ? `${testID}-title` : undefined}>
              {title}
            </Text>
            {count !== undefined && figures ? <CountChip count={count} testID={testID ? `${testID}-count` : undefined} /> : null}
          </View>
          {note && figures ? (
            <Text variant="caption" color="muted" testID={testID ? `${testID}-note` : undefined}>
              {note}
            </Text>
          ) : null}
        </View>
        {body}
      </View>
    </View>
  );
}

export function BentoGrid({ children, testID }: { children: ReactNode; testID?: string }) {
  const { width: windowWidth } = useWindowDimensions();
  const [width, setWidth] = useState(0);
  const [needs, setNeeds] = useState<number[]>([]);
  const tiles = Children.toArray(children).filter(isValidElement) as ReactElement<BentoTileProps>[];
  const columns = bentoColumns(windowWidth);
  const grid = layoutBento(
    tiles.map((t) => t.props.span ?? "1x1"),
    { columns, width: Math.max(width, 1), gap: BENTO_GAP, rowHeight: BENTO_ROW_HEIGHT },
  );
  const { placed, height } = fitRows(grid.placed, needs, { rowHeight: BENTO_ROW_HEIGHT, gap: BENTO_GAP });
  const report = useCallback((i: number, h: number) => {
    setNeeds((prev) => {
      if (Math.abs((prev[i] ?? 0) - h) < 1) return prev;
      const next = [...prev];
      next[i] = h;
      return next;
    });
  }, []);
  return (
    <View testID={testID} {...webData({ columns: String(columns) })} onLayout={(e) => setWidth(e.nativeEvent.layout.width)} style={{ height, width: "100%" }}>
      {width > 0
        ? tiles.map((tile, i) => (
            <View key={tile.key ?? i} style={{ position: "absolute", left: placed[i].x, top: placed[i].y, width: placed[i].width, height: placed[i].height }}>
              <NeedContext.Provider value={(h) => report(i, h)}>{tile}</NeedContext.Provider>
            </View>
          ))
        : null}
    </View>
  );
}
