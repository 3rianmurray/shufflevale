import { SymbolView } from 'expo-symbols';
import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';

import * as haptics from '../lib/haptics';
import { colors } from '../theme';
import { MAX_TEXT_SCALE, Text } from './Text';

/** The tabs' text, its line at the standard text size. */
const TAB_TEXT = 14;
const TAB_LINE = 18;
/** Space round a tab's text, between tabs, and under the row. */
const TAB_PAD = 14;
const GAP = 8;
const BOTTOM = 8;
/** How long a tab is held before it lifts, and how far it's then dragged before it counts as moved. */
const HOLD_MS = 300;
const MOVED = 10;

/**
 * A kit's tabs: tap one to go to its page; hold one and its options open as it lifts, and dragging it on (the options
 * put away) moves the page. The + at the end goes to the blank page, where a page is added.
 */
export function KitTabs({
  pages,
  current,
  disabled,
  onPick,
  onMove,
  onHold,
  onDragOn,
}: {
  pages: { id: string; name: string }[];
  /** The page on screen (`pages.length` for the blank one). */
  current: number;
  disabled: boolean;
  onPick: (i: number) => void;
  onMove: (from: number, to: number) => void;
  /** A tab held (as it lifts): its options. */
  onHold: (i: number) => void;
  /** The held tab dragged on, to move it: its options put away. */
  onDragOn: () => void;
}) {
  const { width, fontScale } = useWindowDimensions();
  // Sized from the text size setting, so changing it re-fits the row.
  const height = Math.ceil(TAB_LINE * Math.min(fontScale, MAX_TEXT_SCALE)) + TAB_PAD;
  const scroll = useRef<ScrollView>(null);
  const [layouts, setLayouts] = useState<Record<number, { x: number; w: number }>>({});
  const [drag, setDrag] = useState<{ from: number; dx: number } | null>(null);
  /** The held tab has been dragged on (its options put away). Kept in a box (not a ref), read only by the gesture. */
  const [held] = useState(() => ({ dragged: false }));

  // Keep the current page's tab centered, so swiping to a page far along the row doesn't leave its tab off screen.
  const shown = layouts[current];
  useEffect(() => {
    if (!shown) return;
    scroll.current?.scrollTo({ x: Math.max(0, shown.x + shown.w / 2 - width / 2), animated: true });
  }, [shown, width]);

  /** Where a tab dragged `dx` from `from` would land: past each other tab whose middle it has crossed. */
  const landing = (from: number, dx: number) => {
    const at = layouts[from];
    if (!at) return from;
    const middle = at.x + at.w / 2 + dx;
    return pages.filter((_, i) => i !== from && layouts[i] && layouts[i].x + layouts[i].w / 2 < middle).length;
  };
  const to = drag ? landing(drag.from, drag.dx) : 0;
  /** How far a tab is drawn from its own place while one's dragged: that one with the finger, the rest making room. */
  const shift = (i: number) => {
    if (!drag) return 0;
    if (i === drag.from) return drag.dx;
    const room = (layouts[drag.from]?.w ?? 0) + GAP;
    if (i > drag.from && i <= to) return -room;
    if (i < drag.from && i >= to) return room;
    return 0;
  };

  return (
    <ScrollView
      ref={scroll}
      horizontal
      scrollEnabled={!drag}
      showsHorizontalScrollIndicator={false}
      alwaysBounceVertical={false}
      style={{ height: height + BOTTOM, flexGrow: 0 }}
      contentContainerStyle={styles.tabs}>
      {pages.map((page, i) => {
        const tap = Gesture.Tap()
          .runOnJS(true)
          .enabled(!disabled)
          .onEnd((_, ok) => {
            if (ok) onPick(i);
          });
        const hold = Gesture.Pan()
          .runOnJS(true)
          .enabled(!disabled)
          .activateAfterLongPress(HOLD_MS)
          .onStart(() => {
            haptics.lift();
            setDrag({ from: i, dx: 0 });
            held.dragged = false;
            onHold(i);
          })
          .onUpdate((e) => {
            setDrag({ from: i, dx: e.translationX });
            if (!held.dragged && Math.abs(e.translationX) >= MOVED) {
              held.dragged = true;
              onDragOn();
            }
          })
          .onEnd((e, ok) => {
            if (!ok || Math.abs(e.translationX) < MOVED) return;
            const place = landing(i, e.translationX);
            if (place !== i) {
              haptics.drop();
              onMove(i, place);
            }
          })
          .onFinalize(() => setDrag((d) => (d?.from === i ? null : d)));
        return (
          <GestureDetector key={page.id} gesture={Gesture.Exclusive(hold, tap)}>
            <View
              onLayout={(e) => {
                const { x, width: w } = e.nativeEvent.layout;
                setLayouts((all) => (all[i]?.x === x && all[i]?.w === w ? all : { ...all, [i]: { x, w } }));
              }}
              accessible
              accessibilityRole="tab"
              accessibilityState={{ selected: i === current }}
              accessibilityHint="Hold and drag to move this page."
              accessibilityActions={[{ name: 'activate' }, { name: 'longpress', label: 'Page options' }]}
              onAccessibilityAction={(e) => (e.nativeEvent.actionName === 'longpress' ? onHold(i) : onPick(i))}
              style={[
                styles.tab,
                { height, transform: [{ translateX: shift(i) }] },
                i === current && styles.tabActive,
                drag?.from === i && styles.lifted,
              ]}>
              <Text style={[styles.tabText, i === current && { color: colors.accentText }]} numberOfLines={1}>
                {page.name}
              </Text>
            </View>
          </GestureDetector>
        );
      })}
      <Pressable
        onPress={() => onPick(pages.length)}
        disabled={disabled}
        accessibilityRole="tab"
        accessibilityState={{ selected: current === pages.length }}
        accessibilityLabel="Add a page"
        style={[styles.tab, { height }, current === pages.length && styles.tabActive]}>
        <SymbolView
          name={{ ios: 'plus', android: 'add', web: 'add' }}
          size={15}
          weight="semibold"
          tintColor={current === pages.length ? colors.accentText : colors.text}
        />
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  // Centered when the tabs fit across the screen; scrolls when they don't.
  tabs: { flexGrow: 1, justifyContent: 'center', paddingHorizontal: 12, paddingBottom: BOTTOM, gap: GAP, alignItems: 'center' },
  tab: {
    paddingHorizontal: 14,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: 16,
    // The same dark glass as the top bar's buttons.
    backgroundColor: 'rgba(8,18,26,0.55)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.22)',
    maxWidth: 180,
  },
  tabActive: { backgroundColor: colors.accent },
  lifted: { zIndex: 1, opacity: 0.85, borderColor: colors.accent, borderWidth: 2 },
  tabText: { color: colors.text, fontSize: TAB_TEXT, fontWeight: '600' },
});
