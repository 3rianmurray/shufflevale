import { SymbolView } from 'expo-symbols';
import { useEffect, useLayoutEffect, useMemo, useState } from 'react';
import type { ComponentProps, ReactNode } from 'react';
import { Animated, Easing, Modal, PanResponder, Platform, Pressable, ScrollView, StyleSheet, Switch, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import * as haptics from '../lib/haptics';
import { colors } from '../theme';
import type { SheetTile } from './ActionSheet';
import { Text } from './Text';
import { ALL_ORIENTATIONS } from '../lib/orientations';
import { inTileRows } from '../lib/tileRows';
import { placeWindow } from '../lib/windowSpot';
import type { Point, Rect } from '../lib/windowSpot';

/** How long it takes to come and go. */
const IN_MS = 180;
const OUT_MS = 150;
/** A swipe on the card this long, or this fast, sends it (and this view) away; anything less springs back. */
const SWIPE_AWAY = 70;
const SWIPE_SPEED = 0.6;
/** How long the row takes to slide over to the next card, once one's swiped (or tapped) to. */
const STEP_MS = 170;
/** The room between the card and those beside it (the next and the one before, peeking in from the sides). */
const SIDE_GAP = 18;
/** A finger moving less than this on the card is a tap. */
const TAP_SLOP = 8;

/**
 * A row in the list under a card's buttons, for its less used options: one action (a chevron if it shows more,
 * red if it's destructive), a few actions side by side (e.g. Turn: Left | Right), or a switch.
 */
export type FocusRow =
  /** Stays open after, unless it shows `more` (another menu), is `destructive` (it goes), or `closes`. */
  | { kind: 'action'; label: string; onPress: () => void; destructive?: boolean; more?: boolean; keepsOpen?: boolean; closes?: boolean }
  | { kind: 'pair'; label: string; options: { label: string; onPress: () => void }[] }
  /** A few icon buttons side by side, each lit while it's on (e.g. Align: left | center | right); the view stays open. */
  | { kind: 'icons'; label: string; options: { label: string; icon: { ios: string; android: string; web: string }; on: boolean; onPress: () => void }[] }
  | { kind: 'toggle'; label: string; value: boolean; onChange: (on: boolean) => void };

interface Props {
  visible: boolean;
  /** The card, drawn at the size it's given. */
  card: ReactNode;
  title?: string;
  /** Its options, as round buttons under it. Choosing one leaves this open, unless it `closes`. */
  tiles: SheetTile[];
  /** Its other options, as a quiet list under the buttons, with Done at the foot. */
  rows?: FocusRow[];
  /** Shown under the card instead of its options, e.g. for dealing. */
  panel?: ReactNode;
  onClose: () => void;
  /** Shown over it, filling the screen (the card full size); this stays open underneath. */
  overlay?: ReactNode;
  /**
   * Instead of a copy of the card: the thing itself, where it lies (the camera glides in on it), the table round it
   * not darkened (so this isn't drawn: only its being given counts). The options sit at the bottom of the screen
   * (an iPhone on its side: at the right), and onOptionsAt says where they start, so it can be centered in the room
   * above them (or left of them).
   */
  spotlight?: ReactNode;
  onOptionsAt?: (at: Point) => void;
  /**
   * Compact, beside it (on iPad): where the thing is on screen. Its options float in a small panel next to it,
   * nothing darkened, and the panel can be dragged elsewhere (by its title, or the grip in its corner).
   */
  near?: { x: number; y: number; w: number; h: number };
  /** The compact panel says where it is (its corner and size) as it opens and wherever it's let go. */
  onPlace?: (rect: Rect) => void;
  /**
   * Compact, placed (on iPad), for what isn't one thing (several picked out): directly above the finger, or where
   * the last window was and off what it's for (see placeWindow).
   */
  place?: { at?: Point; from?: Rect; avoid?: Rect };
  /**
   * The card swiped sideways steps to the next one (1, swiped left) or the one before (-1), e.g. through a hand; it
   * then only moves sideways, and is never thrown away. Gives what shows it, or null if there's none that way (the
   * card springs back).
   */
  onStep?: (dir: 1 | -1) => (() => void) | null;
  /** With onStep: the cards either side of it, peeking in from the screen's edges (tapping one steps to it). */
  sides?: { before?: ReactNode; after?: ReactNode };
  /** With onStep: which card it is, so the row is put back in the middle once the one stepped to is shown. */
  cardKey?: string;
}

/**
 * A card brought up close: the screen behind darkened, the card in the middle, and its options floating under it.
 * Many ways out: tap the card or the background, swipe the card away, or choose an option.
 */
export function CardFocus(props: Props) {
  const { visible, onClose } = props;
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  // What it shows, kept while it fades away (whatever it showed may be gone by then).
  const kept = useMemo(() => {
    const box: { last: Props | null } = { last: null };
    return { keep: (p: Props) => Object.assign(box, { last: p }), get: () => box.last };
  }, []);
  if (visible) kept.keep(props);
  const { card, title, tiles, rows, panel, overlay, spotlight, near, place, sides } = visible ? props : (kept.get() ?? props);
  const { onOptionsAt } = props;
  const { width: screenW } = useWindowDimensions();
  // An iPhone on its side: too short for the card over its options, so they're side by side (the options scroll
  // if they're still too tall).
  const sideways = !(Platform.OS === 'ios' && Platform.isPad) && screenW > height;
  /** The compact panel's height, once laid out (it's placed beside the thing by it). */
  const [panelH, setPanelH] = useState<number | null>(null);

  const [mounted, setMounted] = useState(visible);
  if (visible && !mounted) setMounted(true);
  const [anim] = useState(() => ({ shown: new Animated.Value(0), pan: new Animated.ValueXY() }));
  useEffect(() => {
    if (visible) {
      anim.pan.setOffset({ x: 0, y: 0 });
      anim.pan.setValue({ x: 0, y: 0 });
      Animated.timing(anim.shown, { toValue: 1, duration: IN_MS, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
    } else {
      Animated.timing(anim.shown, { toValue: 0, duration: OUT_MS, easing: Easing.in(Easing.quad), useNativeDriver: true }).start(
        ({ finished }) => finished && setMounted(false),
      );
    }
  }, [visible, anim]);

  // The card: a tap closes it, a swipe throws it away (closing it), a short drag springs back. With onStep, it only
  // moves sideways, and a swipe steps to the next card instead.
  const [latest] = useState(() => {
    const box = { onClose, height, onStep: props.onStep };
    return { set: (next: typeof box) => Object.assign(box, next), get: () => box };
  });
  latest.set({ onClose, height, onStep: props.onStep });
  // Stepping: the card and those beside it are one row, slid over till the next is in the middle; once it's shown
  // there (its key comes in), the row's put straight back. Their widths, as laid out.
  const [row] = useState(() => {
    const box = { mid: 0, before: 0, after: 0, pending: false };
    const set = (next: Partial<typeof box>) => Object.assign(box, next);
    const back = () => Animated.spring(anim.pan, { toValue: { x: 0, y: 0 }, useNativeDriver: true }).start();
    const step = (dir: 1 | -1) => {
      const show = box.pending ? null : latest.get().onStep?.(dir);
      if (!show) return back();
      const far = box.mid / 2 + SIDE_GAP + (dir > 0 ? box.after : box.before) / 2;
      set({ pending: true });
      haptics.tick();
      Animated.timing(anim.pan, { toValue: { x: -dir * far, y: 0 }, duration: STEP_MS, easing: Easing.out(Easing.quad), useNativeDriver: true }).start(show);
    };
    return { get: () => box, set, back, step };
  });
  useLayoutEffect(() => {
    if (!row.get().pending) return;
    row.set({ pending: false });
    anim.pan.setValue({ x: 0, y: 0 });
  }, [props.cardKey, row, anim]);
  useEffect(() => {
    if (visible) row.set({ pending: false });
  }, [visible, row]);
  const [cardTouches] = useState(() =>
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      // Stepping through: only sideways.
      onPanResponderMove: (_, g) => anim.pan.setValue({ x: g.dx, y: latest.get().onStep ? 0 : g.dy }),
      onPanResponderRelease: (_, g) => {
        const moved = Math.hypot(g.dx, g.dy);
        if (moved < TAP_SLOP) return latest.get().onClose();
        const thrown = moved > SWIPE_AWAY || Math.hypot(g.vx, g.vy) > SWIPE_SPEED;
        if (latest.get().onStep) {
          // Swiped sideways far or fast enough: the next card (or the one before) slides into the middle. Else back.
          const sideways = Math.abs(g.dx) > SWIPE_AWAY || Math.abs(g.vx) > SWIPE_SPEED;
          return sideways && Math.abs(g.dx) > Math.abs(g.dy) / 2 ? row.step(g.dx < 0 ? 1 : -1) : row.back();
        }
        if (thrown) {
          // Carried on the way it was thrown, off the screen, as it all fades.
          const k = latest.get().height / Math.max(1, moved);
          Animated.timing(anim.pan, {
            toValue: { x: g.dx * k, y: g.dy * k },
            duration: OUT_MS + 60,
            easing: Easing.in(Easing.quad),
            useNativeDriver: true,
          }).start();
          haptics.tick();
          return latest.get().onClose();
        }
        Animated.spring(anim.pan, { toValue: { x: 0, y: 0 }, useNativeDriver: true }).start();
      },
      onPanResponderTerminate: () => Animated.spring(anim.pan, { toValue: { x: 0, y: 0 }, useNativeDriver: true }).start(),
    }),
  );

  // Where the compact panel is (its place, and how far it has been dragged: counted here from the finger, not read
  // back from the animation, which runs natively and reports late), kept outside React state: its drag is made once.
  const [spotBox] = useState(() => {
    const box = { x: 0, y: 0, w: 0, h: 0, offX: 0, offY: 0, startX: 0, startY: 0, onPlace: undefined as Props['onPlace'] };
    return { set: (next: Partial<typeof box>) => Object.assign(box, next), get: () => box };
  });
  useEffect(() => {
    if (visible) spotBox.set({ offX: 0, offY: 0, startX: 0, startY: 0 });
  }, [visible, spotBox]);
  // The compact panel, dragged by its title or its corner grip: it stays where it's let go (and says where).
  const [panelTouches] = useState(() => {
    const told = () => {
      const b = spotBox.get();
      b.onPlace?.({ x: b.x + b.offX, y: b.y + b.offY, w: b.w, h: b.h });
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderGrant: () => {
        const b = spotBox.get();
        spotBox.set({ startX: b.offX, startY: b.offY });
      },
      onPanResponderMove: (_, g) => {
        const b = spotBox.get();
        spotBox.set({ offX: b.startX + g.dx, offY: b.startY + g.dy });
        anim.pan.setValue({ x: b.startX + g.dx, y: b.startY + g.dy });
      },
      onPanResponderRelease: told,
      onPanResponderTerminate: told,
    });
  });
  // Where the compact panel goes: placed as asked (above a finger, or where the last window was), or beside the thing.
  const compactAt = (h: number) =>
    place
      ? placeWindow({ screen: { w: screenW, h: height }, insets, size: { w: COMPACT_W, h }, ...place })
      : near
        ? compactSpot(near, h, screenW, height, insets)
        : null;
  // Told where it settles, once it's measured and placed.
  const settled = panelH !== null ? compactAt(panelH) : null;
  const settledX = settled ? Math.round(settled.x) : null;
  const settledY = settled ? Math.round(settled.y) : null;
  useEffect(() => {
    if (!visible || settledX === null || settledY === null || panelH === null) return;
    // (Wherever it's been dragged since it opened, too.)
    const { offX, offY } = spotBox.get();
    props.onPlace?.({ x: settledX + offX, y: settledY + offY, w: COMPACT_W, h: panelH });
    // Only when it settles somewhere, not whenever the caller's function is new.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, settledX, settledY, panelH]);

  // It stays open to change more (Done puts it away), but for what opens something else in its place (another
  // menu, typing, a picture), or takes the thing away.
  const choose = (t: SheetTile) => {
    if (t.closes && !t.keepsOpen) onClose();
    t.onPress();
  };

  // Its options: as round buttons, then a quiet list (or, instead, the panel given).
  const options = panel ?? (
      <>
      {/* In even rows of up to four, each centered (see tileRows). */}
      <View style={styles.tiles}>
        {inTileRows(tiles).map((row, r) => (
          <View key={r} style={styles.tileRow}>
            {row.map((t) => (
              <Pressable
                key={t.label}
                onPress={() => choose(t)}
                disabled={t.disabled}
                accessibilityRole="button"
                accessibilityLabel={t.label}
                style={({ pressed }) => [styles.tile, pressed && { opacity: 0.6 }, t.disabled && { opacity: 0.35 }]}>
                <View style={styles.tileIcon}>
                  <SymbolView name={t.icon} size={22} tintColor={t.destructive ? colors.danger : colors.text} />
                </View>
                <Text style={[styles.tileText, t.destructive && { color: colors.danger }]} numberOfLines={1}>
                  {t.label}
                </Text>
              </Pressable>
            ))}
          </View>
        ))}
      </View>
      {rows?.length ? (
        <View style={styles.list}>
          {rows.map((r, i) => (
            <View key={r.label} style={[styles.row, i > 0 && styles.rowLine, r.kind === 'action' && r.destructive && styles.dangerRow]}>
              {r.kind === 'action' ? (
                <Pressable
                  onPress={() => {
                    if ((r.more || r.destructive || r.closes) && !r.keepsOpen) onClose();
                    r.onPress();
                  }}
                  accessibilityRole="button"
                  style={({ pressed }) => [styles.rowPress, pressed && { opacity: 0.6 }]}>
                  <Text style={[styles.rowText, r.destructive && { color: colors.danger }]}>{r.label}</Text>
                  {r.more ? <Text style={styles.chevron}>›</Text> : null}
                </Pressable>
              ) : r.kind === 'pair' ? (
                <>
                  <Text style={styles.rowText}>{r.label}</Text>
                  <View style={styles.pair}>
                    {r.options.map((o) => (
                      <Pressable
                        key={o.label}
                        onPress={() => {
                          haptics.tick();
                          o.onPress();
                        }}
                        accessibilityRole="button"
                        accessibilityLabel={`${r.label} ${o.label}`}
                        style={({ pressed }) => [styles.pairButton, pressed && { opacity: 0.6 }]}>
                        <Text style={styles.pairText}>{o.label}</Text>
                      </Pressable>
                    ))}
                  </View>
                </>
              ) : r.kind === 'icons' ? (
                <>
                  <Text style={styles.rowText}>{r.label}</Text>
                  <View style={styles.pair}>
                    {r.options.map((o) => (
                      <Pressable
                        key={o.label}
                        onPress={() => {
                          haptics.tick();
                          o.onPress();
                        }}
                        accessibilityRole="button"
                        accessibilityLabel={o.label}
                        accessibilityState={{ selected: o.on }}
                        style={({ pressed }) => [styles.iconButton, o.on && styles.iconButtonOn, pressed && { opacity: 0.6 }]}>
                        <SymbolView
                          name={o.icon as ComponentProps<typeof SymbolView>['name']}
                          size={17}
                          weight="semibold"
                          tintColor={o.on ? colors.accentText : colors.text}
                        />
                      </Pressable>
                    ))}
                  </View>
                </>
              ) : (
                <>
                  <Text style={[styles.rowText, styles.rowLabel]} numberOfLines={1}>
                    {r.label}
                  </Text>
                  {/* In a slot of its own on the right, centered in the row, as the other rows' ends are. */}
                  <View style={styles.switchSlot}>
                    <Switch value={r.value} onValueChange={r.onChange} trackColor={{ true: colors.accent, false: undefined }} accessibilityLabel={r.label} />
                  </View>
                </>
              )}
            </View>
          ))}
        </View>
      ) : null}
      </>
  );
  // Done, under what scrolls (so it's always in reach), but for a panel given (which has its own).
  const done = panel ? null : (
    <Pressable onPress={onClose} accessibilityRole="button" style={({ pressed }) => [styles.done, pressed && { opacity: 0.6 }]}>
      <Text style={styles.doneText}>Done</Text>
    </Pressable>
  );
  /** The most of the screen's height a menu takes, so what it's changing stays in sight above it (the rest scrolls). */
  const most = Math.round(height * MENU_SHARE);

  const compact = compactAt(panelH ?? 0);
  // At the bottom, like every other menu: when something's lit up, or when there's no card to show (several picked out).
  const bottomed = !!spotlight || !card;
  if (compact) {
    // Beside it (see compactSpot), or placed as asked.
    const { x, y } = compact;
    spotBox.set({ x, y, w: COMPACT_W, h: panelH ?? 0, onPlace: props.onPlace });
    return (
      <Modal visible={mounted} transparent animationType="none" supportedOrientations={ALL_ORIENTATIONS} onRequestClose={onClose}>
        {/* Nothing darkened: a tap anywhere else closes it. */}
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" />
        <Animated.View
          onLayout={(e) => setPanelH(e.nativeEvent.layout.height)}
          style={[
            styles.compact,
            { left: x, top: y, width: COMPACT_W, maxHeight: most },
            {
              opacity: panelH === null ? 0 : anim.shown,
              transform: [...anim.pan.getTranslateTransform(), { scale: anim.shown.interpolate({ inputRange: [0, 1], outputRange: [0.94, 1] }) }],
            },
          ]}>
          <View {...panelTouches.panHandlers} style={styles.compactHead}>
            <Text style={styles.compactTitle} numberOfLines={1}>
              {title}
            </Text>
          </View>
          <ScrollView bounces={false} alwaysBounceVertical={false} style={styles.compactScroll} contentContainerStyle={styles.compactContent}>
            {options}
          </ScrollView>
          {done}
          {/* The grip: it can be moved (as a window's corner, or a zone's). */}
          <View {...panelTouches.panHandlers} style={styles.compactGripSpot} hitSlop={10}>
            <View style={styles.compactGrip} />
          </View>
        </Animated.View>
        {overlay}
      </Modal>
    );
  }

  return (
    <Modal visible={mounted} transparent animationType="none" supportedOrientations={ALL_ORIENTATIONS} onRequestClose={onClose}>
      {/*
        The screen behind (darkened behind a card shown on its own; left as it is with the thing framed above the
        options, which is seen just where it lies); tapping it closes this.
      */}
      <Animated.View style={[StyleSheet.absoluteFill, !spotlight && card ? styles.backdrop : null, { opacity: anim.shown }]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" />
      </Animated.View>
      <Animated.View
        pointerEvents="box-none"
        style={[
          styles.middle,
          sideways && styles.sideways,
          bottomed && styles.bottom,
          {
            paddingTop: insets.top + 12,
            paddingBottom: insets.bottom + 16,
            paddingLeft: insets.left,
            paddingRight: sideways && bottomed ? insets.right + 16 : insets.right,
          },
          {
            opacity: anim.shown,
            transform: [{ scale: anim.shown.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1] }) }],
          },
        ]}>
        {bottomed ? null : (
          <View pointerEvents="box-none" style={styles.cardSide}>
            {title ? <Text style={styles.title}>{title}</Text> : null}
            <Animated.View {...cardTouches.panHandlers} style={{ transform: anim.pan.getTranslateTransform() }}>
              <View onLayout={(e) => row.set({ mid: e.nativeEvent.layout.width })}>{card}</View>
              {/* Stepping through: the cards either side, peeking in from the edges (a tap steps to one). */}
              {props.onStep && sides?.before ? (
                <Pressable
                  onPress={() => row.step(-1)}
                  onLayout={(e) => row.set({ before: e.nativeEvent.layout.width })}
                  accessibilityRole="button"
                  accessibilityLabel="Card before"
                  style={[styles.side, styles.sideBefore]}>
                  {sides.before}
                </Pressable>
              ) : null}
              {props.onStep && sides?.after ? (
                <Pressable
                  onPress={() => row.step(1)}
                  onLayout={(e) => row.set({ after: e.nativeEvent.layout.width })}
                  accessibilityRole="button"
                  accessibilityLabel="Next card"
                  style={[styles.side, styles.sideAfter]}>
                  {sides.after}
                </Pressable>
              ) : null}
            </Animated.View>
          </View>
        )}
        <View
          pointerEvents="box-none"
          style={[
            styles.options,
            sideways && { alignSelf: 'center', width: Math.min(COMPACT_W, screenW * 0.5) },
            // On its side, it's beside the thing (the whole height); otherwise under it, at most MENU_SHARE of the screen.
            { maxHeight: sideways ? height - insets.top - insets.bottom - 28 : most },
          ]}
          onLayout={(e) => visible && onOptionsAt?.({ x: e.nativeEvent.layout.x, y: e.nativeEvent.layout.y })}>
        {bottomed && title ? <Text style={styles.title}>{title}</Text> : null}
        {/* In a solid panel, as the iPad's windows are, so nothing behind it gets in the way of its buttons. */}
        <View style={[styles.optionsPanel, sideways && styles.panelSideways]}>
          <ScrollView
            bounces={false}
            alwaysBounceVertical={false}
            contentContainerStyle={styles.optionsContent}
            scrollIndicatorInsets={{ top: 18, bottom: 18 }}>
            {options}
          </ScrollView>
          {done ? <View style={styles.doneSpot}>{done}</View> : null}
        </View>
        </View>
      </Animated.View>
      {overlay}
    </Modal>
  );
}

const ICON = 52;
/**
 * The most of the screen's height this menu takes (the rest of it scrolls), so the thing it's changing stays in sight
 * above it. Only this one (a table's long-press and ••• menu): other menus keep their own heights.
 */
const MENU_SHARE = 0.5;
/** The solid color of the options' panel (the same in the table's other windows: see ActionSheet). */
const PANEL = '#08121a';
/** The compact panel (on iPad): its width (four buttons to a row, with room round them), and its gap from the thing it's beside. */
const COMPACT_W = 372;
const COMPACT_GAP = 16;
const ROW_H = 44;

/**
 * Where the compact panel's top left goes: beside the thing, on the right if there's room (else the left, else
 * over it), level with its middle, on screen.
 */
function compactSpot(
  near: { x: number; y: number; w: number; h: number },
  panelH: number,
  screenW: number,
  height: number,
  insets: { top: number; bottom: number },
): { x: number; y: number } {
  const right = near.x + near.w + COMPACT_GAP;
  const left = near.x - COMPACT_GAP - COMPACT_W;
  const x =
    right + COMPACT_W <= screenW - 12 ? right : left >= 12 ? left : Math.max(12, Math.min(screenW - COMPACT_W - 12, near.x + near.w / 2 - COMPACT_W / 2));
  const y = Math.max(insets.top + 8, Math.min(height - insets.bottom - panelH - 8, near.y + near.h / 2 - panelH / 2));
  return { x, y };
}

const styles = StyleSheet.create({
  backdrop: { backgroundColor: 'rgba(0,0,0,0.3)' },
  middle: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', gap: 18 },
  // With the thing lit up where it lies: the options at the foot of the screen, under it.
  bottom: { justifyContent: 'flex-end' },
  // An iPhone on its side: the card and its options side by side (or the options at the right, the thing lit up
  // left of them).
  sideways: { flexDirection: 'row', gap: 28 },
  cardSide: { alignItems: 'center', gap: 18 },
  // The cards either side of it, dimmed, just past its edges (most of them off the screen).
  side: { position: 'absolute', top: 0, bottom: 0, justifyContent: 'center', opacity: 0.5 },
  sideBefore: { right: '100%', marginRight: SIDE_GAP },
  sideAfter: { left: '100%', marginLeft: SIDE_GAP },
  options: { alignItems: 'center', gap: 18, alignSelf: 'stretch' },
  // The options' panel, solid, framed: the compact one floating beside the thing, and the one under it otherwise.
  compact: {
    position: 'absolute',
    alignItems: 'center',
    gap: 14,
    paddingTop: 4,
    paddingBottom: 18,
    borderRadius: 18,
    backgroundColor: PANEL,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.25)',
    shadowColor: '#000',
    shadowOpacity: 0.4,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
  },
  optionsPanel: {
    flexShrink: 1,
    width: '94%',
    maxWidth: COMPACT_W,
    borderRadius: 18,
    backgroundColor: PANEL,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.25)',
    shadowColor: '#000',
    shadowOpacity: 0.4,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
  },
  panelSideways: { width: '100%' },
  // What scrolls in the compact panel (Done under it), and Done under what scrolls in the other.
  compactScroll: { flexShrink: 1, alignSelf: 'stretch' },
  compactContent: { alignItems: 'center', gap: 14 },
  doneSpot: { alignItems: 'center', paddingBottom: 16 },
  optionsContent: { alignItems: 'center', gap: 14, paddingTop: 16, paddingBottom: 16 },
  compactHead: { alignSelf: 'stretch', alignItems: 'center', paddingVertical: 10, paddingHorizontal: 16 },
  compactTitle: { color: colors.text, fontSize: 15, fontWeight: '600' },
  compactGripSpot: { position: 'absolute', right: 0, bottom: 0, width: 30, height: 30 },
  compactGrip: { position: 'absolute', right: 7, bottom: 7, width: 14, height: 14, borderRightWidth: 3, borderBottomWidth: 3, borderBottomRightRadius: 6, borderColor: 'rgba(255,255,255,0.85)' },
  title: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '600',
    textShadowColor: 'rgba(0,0,0,0.6)',
    textShadowRadius: 4,
    textShadowOffset: { width: 0, height: 1 },
  },
  tiles: { alignItems: 'center', gap: 14, paddingHorizontal: 16 },
  tileRow: { flexDirection: 'row', justifyContent: 'center', gap: 14 },
  tile: { width: 72, alignItems: 'center', gap: 6 },
  // The quiet list of other options under the buttons.
  list: {
    width: '92%',
    maxWidth: 360,
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.2)',
    overflow: 'hidden',
  },
  row: { minHeight: ROW_H, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16 },
  rowLine: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(255,255,255,0.14)' },
  dangerRow: { borderTopColor: 'rgba(255,255,255,0.3)' },
  rowPress: { flex: 1, minHeight: ROW_H, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  rowText: { color: colors.text, fontSize: 15, fontWeight: '500' },
  rowLabel: { flex: 1, marginRight: 12 },
  switchSlot: { height: ROW_H, justifyContent: 'center', alignItems: 'flex-end' },
  chevron: { color: colors.textMuted, fontSize: 20 },
  pair: { flexDirection: 'row', gap: 8 },
  pairButton: { paddingHorizontal: 11, paddingVertical: 6, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.1)' },
  pairText: { color: colors.text, fontSize: 14, fontWeight: '600' },
  // Puts it away (it stays open as its options are changed).
  done: { width: '92%', maxWidth: 360, minHeight: ROW_H, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.12)' },
  doneText: { color: colors.text, fontSize: 16, fontWeight: '600' },
  iconButton: { width: 40, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.1)' },
  iconButtonOn: { backgroundColor: colors.accent },
  tileIcon: {
    width: ICON,
    height: ICON,
    borderRadius: ICON / 2,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.25)',
  },
  tileText: { color: colors.text, fontSize: 12, fontWeight: '600' },
});
