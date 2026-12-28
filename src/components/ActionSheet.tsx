import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { SymbolView } from 'expo-symbols';
import type { SymbolViewProps } from 'expo-symbols';
import { Animated, Easing, KeyboardAvoidingView, Modal, PanResponder, Platform, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { previousTourStep, tourStepIndex, useTourStep } from '../lib/tour';
import type { Alignment } from '../lib/sandbox';
import { inTileRows } from '../lib/tileRows';
import { placeWindow } from '../lib/windowSpot';
import type { Point, Rect } from '../lib/windowSpot';
import { colors } from '../theme';
import { AlignIcon } from './AlignIcon';
import { ShapesIcon } from './ShapesIcon';
import { Text } from './Text';
import { TourTip } from './TourOverlay';
import { ALL_ORIENTATIONS } from '../lib/orientations';

export interface SheetAction {
  label: string;
  onPress: () => void;
  destructive?: boolean;
  /** Set when the action opens another modal; iOS can only present it once this sheet has dismissed. */
  opensModal?: boolean;
  /** The sheet stays open, e.g. for an action that shows something over it (see `overlay`). */
  keepsOpen?: boolean;
  /** In a long-press menu (see CardFocus), which otherwise stays open: it closes, e.g. for what opens in its place. */
  closes?: boolean;
  /** Starts a new group of actions: a little space above it. */
  groupStart?: boolean;
  /** Not an action but a group's header (e.g. a deck group's), open or closed, with how many are in it: tapped, `onPress` runs and the sheet stays. */
  folder?: { open: boolean; count: number };
  /** In the group above it: set in a little. */
  inFolder?: boolean;
  /** Part of Shufflevale Pro, not yet unlocked: a gold PRO tag on the right (a tile's, in its corner). It still works: it opens Pro. */
  pro?: boolean;
}

/** An action shown as a small labeled icon tile, in a grid above the other actions. */
export interface SheetTile extends SheetAction {
  /** SF Symbol on iOS, Material Symbol on Android and web. */
  icon: SymbolViewProps['name'];
  /** An icon drawn by the app instead, where there's no symbol like it (see ShapesIcon). */
  drawn?: 'shapes' | Alignment;
  /** Shown dimmed and can't be pressed, e.g. a card's current place. */
  disabled?: boolean;
}

interface Props {
  visible: boolean;
  title?: string;
  /** Optional content shown above the actions, e.g. a large card preview. */
  header?: ReactNode;
  /** Optional content under the title, above the actions: e.g. a featured choice drawn its own way. */
  banner?: ReactNode;
  /** Shown over the sheet, filling the screen, e.g. a card full size; the sheet stays open underneath. */
  overlay?: ReactNode;
  /** Actions shown as a grid of icon tiles, in even rows of up to four (see tileRows), above `actions`. */
  tiles?: SheetTile[];
  /**
   * A second grid under the first, laid out the same way (e.g. what's part of Pro, under what's free), under one
   * PRO tag of its own if it's `moreLocked` (part of Pro, not yet unlocked: its tiles open Pro).
   */
  moreTiles?: SheetTile[];
  moreLocked?: boolean;
  /** One more tile (or two, side by side), under the grid and centered, each as wide as two (e.g. Paste). */
  wideTile?: SheetTile | SheetTile[];
  actions: SheetAction[];
  onClose: () => void;
  /**
   * The bottom button's label, which just closes the sheet: Cancel, unless what's changed in the sheet (e.g. a
   * card's copies) is kept as it's made, when it's Done.
   */
  closeLabel?: string;
  /**
   * Where it shows, instead of a sheet at the bottom (on iPad, over a table): a window floating by `at` (a point
   * on screen, e.g. where the finger was), dragged by its title or the grip in its corner, nothing darkened; or a
   * panel dropped from the top, in the middle, that stays put. Either closes with a tap anywhere else, so has no
   * Cancel (only a `closeLabel` of its own, e.g. Done).
   */
  place?: { kind: 'window'; at?: Point; from?: Rect; avoid?: Rect } | { kind: 'drop'; corner?: 'right' } | { kind: 'center' };
  /** A window says where it is (its corner and size) as it opens and wherever it's let go, for a follow-up to open there. */
  onPlace?: (rect: Rect) => void;
  /** A sheet from the bottom says where its top is on screen, once laid out (for what it's about to be framed above it). */
  onSheetTop?: (y: number) => void;
  /** Nothing behind it darkened (over a table: what it changes stays in plain sight); a tap there still closes it. */
  clear?: boolean;
  /** Goes at once when closed, with no slide (e.g. for another screen to come up straight after: see `afterClose`). */
  closeInstantly?: boolean;
  /** Once it has fully gone (on iOS, after its modal has been dismissed): another screen can come up now. */
  afterClose?: () => void;
}

/** How long the sheet takes to come up, and to go. */
const IN_MS = 260;
const OUT_MS = 200;
/** A window's width (as the table's other windows are: see CardFocus); the dropped panel's width. */
const WINDOW_W = 372;
const DROP_W = 440;
const SIDEWAYS_W = 480;
/** The corners' rounding: a sheet's (or dropped panel's), and a window's. */
const SHEET_RADIUS = 16;
const WINDOW_RADIUS = 18;
/** On iPad the bottom sheet floats this far up from the bottom edge, like the dropped panel floats from the top. */
const PAD_LIFT = 16;

/**
 * A bottom sheet of actions. Each action closes the sheet when pressed. The dimmed backdrop fades in and out
 * over the screen while the sheet itself slides up from the bottom (and back down).
 */
export function ActionSheet(props: Props) {
  const { visible, onClose, closeInstantly } = props;
  const insets = useSafeAreaInsets();
  const pending = useRef<(() => void) | null>(null);
  // The caller's latest `afterClose` (not the one kept from when it was last open: see `shown`).
  const [after] = useState(() => {
    const box = { fn: undefined as (() => void) | undefined };
    return { set: (fn: (() => void) | undefined) => Object.assign(box, { fn }), run: () => box.fn?.() };
  });
  after.set(props.afterClose);
  // 0 is closed, 1 open: the backdrop's opacity, and how far up the sheet has slid.
  const [progress] = useState(() => new Animated.Value(0));
  // Starts below the screen, until the sheet has been measured (it slides in only once it has).
  const { height: screenHeight, width: screenWidth } = useWindowDimensions();
  const pad = Platform.OS === 'ios' && Platform.isPad;
  const sideways = !pad && screenWidth > screenHeight && screenWidth > SIDEWAYS_W;
  const [sheetHeight, setSheetHeight] = useState(screenHeight);
  const [measured, setMeasured] = useState(false);
  // A window, dragged by its title or its grip: it stays where it's let go (back to its place, each time it opens).
  const [pan] = useState(() => new Animated.ValueXY());
  // Where it is, kept outside React state (its drag is made once): its place before it's dragged, how far it has
  // been dragged (counted here from the finger, not read back from the animation, which runs natively and reports
  // late), and who to tell where it ends up.
  const [spotBox] = useState(() => {
    const box = { x: 0, y: 0, w: 0, h: 0, offX: 0, offY: 0, startX: 0, startY: 0, onPlace: undefined as ((r: Rect) => void) | undefined };
    return { set: (next: Partial<typeof box>) => Object.assign(box, next), get: () => box };
  });
  const [windowTouches] = useState(() => {
    const told = () => {
      const b = spotBox.get();
      b.onPlace?.({ x: b.x + b.offX, y: b.y + b.offY, w: b.w, h: b.h });
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        const b = spotBox.get();
        spotBox.set({ startX: b.offX, startY: b.offY });
      },
      onPanResponderMove: (_, g) => {
        const b = spotBox.get();
        spotBox.set({ offX: b.startX + g.dx, offY: b.startY + g.dy });
        pan.setValue({ x: b.startX + g.dx, y: b.startY + g.dy });
      },
      onPanResponderRelease: told,
      onPanResponderTerminate: told,
    });
  });
  // What the sheet shows, kept from when it was last open: while it slides away, whatever it was showing may
  // already be gone (the card just moved, the group just deleted), and it should leave as it was.
  const shown = useMemo(() => {
    const box: { last: Props | null } = { last: null };
    return { keep: (p: Props) => Object.assign(box, { last: p }), get: () => box.last };
  }, []);
  if (visible) shown.keep(props);
  const showing = visible ? props : (shown.get() ?? props);
  const { title, header, banner, tiles, moreTiles, moreLocked, actions, overlay, place, onPlace } = showing;
  const wideTiles = showing.wideTile ? [showing.wideTile].flat() : [];
  // A window or a dropped panel closes with a tap elsewhere: no Cancel, only a close button of its own (Done).
  const closeLabel = showing.closeLabel ?? (place ? null : 'Cancel');
  // The modal stays up after `visible` goes false until the sheet has slid away.
  const [mounted, setMounted] = useState(visible);
  if (visible && !mounted) setMounted(true);
  // Or, closed instantly, it goes now.
  if (!visible && mounted && closeInstantly) setMounted(false);

  // The walkthrough, when its step is about one of this menu's choices: the tip shows here, by that choice.
  const tour = useTourStep();
  // (Or a step about what the menu shows, rather than one of its choices: the tip shows here, with nothing marked.)
  const guided =
    visible && (tour?.step.inMenu || (tour?.step.tile && [...(tiles ?? []), ...(moreTiles ?? []), ...wideTiles, ...actions].some((a) => a.label === tour.step.tile)))
      ? tour
      : null;
  const guide = useMemo(() => {
    const box = { chosen: false, was: false, step: -1 };
    return { box };
  }, []);
  // Closed without doing what it asked (still on that step): back to the step that opens the menu, so the player
  // isn't left stranded.
  useEffect(() => {
    if (guided) {
      Object.assign(guide.box, { was: true, chosen: false, step: guided.index });
      return;
    }
    if (!visible && guide.box.was) {
      if (!guide.box.chosen && tourStepIndex() === guide.box.step) previousTourStep();
      Object.assign(guide.box, { was: false, chosen: false, step: -1 });
    }
  }, [guided, visible, guide]);
  const isGuided = (a: SheetAction) => guided?.step.tile === a.label;
  // Everything else is grayed out and can't be pressed meanwhile (Cancel still closes the menu).
  const isOff = (a: SheetAction) => !!guided && !isGuided(a);

  // A window opens in its own place (not dragged), wherever the last one was dragged to.
  useEffect(() => {
    if (!visible) return;
    spotBox.set({ offX: 0, offY: 0, startX: 0, startY: 0 });
    pan.setOffset({ x: 0, y: 0 });
    pan.setValue({ x: 0, y: 0 });
  }, [visible, pan, spotBox]);

  // Where a window goes: directly above the finger that opened it, or (a follow-up) where the last window was, off
  // what it's for. Told to whoever's asked, whenever it settles (and, by its drag, wherever it's let go).
  const winW = Math.min(WINDOW_W, screenWidth - 24);
  const winH = measured ? sheetHeight : 0;
  const winSpot =
    place?.kind === 'window'
      ? placeWindow({ screen: { w: screenWidth, h: screenHeight }, insets, size: { w: winW, h: winH }, at: place.at, from: place.from, avoid: place.avoid })
      : null;
  const winX = winSpot?.x;
  const winY = winSpot?.y;
  useEffect(() => {
    if (!visible || !measured || winX === undefined || winY === undefined) return;
    // (Wherever it's been dragged since it opened, too.)
    const { offX, offY } = spotBox.get();
    onPlace?.({ x: winX + offX, y: winY + offY, w: winW, h: winH });
    // Only when it settles somewhere, not whenever the caller's function is new.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, measured, winX, winY, winW, winH]);

  useEffect(() => {
    if (visible && !measured) return;
    if (visible) {
      Animated.timing(progress, { toValue: 1, duration: IN_MS, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
    } else if (closeInstantly) {
      // (Already gone: see `mounted`.)
      progress.setValue(0);
    } else {
      Animated.timing(progress, { toValue: 0, duration: OUT_MS, easing: Easing.in(Easing.quad), useNativeDriver: true }).start(
        ({ finished }) => finished && setMounted(false),
      );
    }
  }, [visible, measured, progress, closeInstantly]);

  const run = (a: SheetAction) => {
    if (isGuided(a)) Object.assign(guide.box, { chosen: true });
    if (a.keepsOpen) return a.onPress();
    if (a.opensModal && Platform.OS === 'ios') {
      pending.current = a.onPress;
      onClose();
    } else {
      onClose();
      a.onPress();
    }
  };

  // Measured as it comes (not while it goes: its size changing then would make it jump).
  const measure = (h: number) => {
    if (!visible) return;
    setSheetHeight(h);
    setMeasured(true);
  };
  // What it holds, whichever way it shows: the title (but in a window, it's in the window's top), what's above
  // the choices, the choices, and its close button.
  // The tiles in even rows of up to four, each centered (see tileRows), every tile as wide as the fullest row's
  // (a share of the width), the second grid's too; the wide tile under them, as wide as two.
  const tileRowsShown = tiles?.length ? inTileRows(tiles) : [];
  const moreRowsShown = moreTiles?.length ? inTileRows(moreTiles) : [];
  const cellShare = 100 / Math.max(2, ...[...tileRowsShown, ...moreRowsShown].map((x) => x.length));
  // `locked`: part of Pro, not yet unlocked (the second grid's, when it's `moreLocked`): grayed out, but it still
  // works (it opens Pro), so it's plainly apart from what's under it (e.g. Paste).
  const tileButton = (t: SheetTile, span = 1, locked = false) => (
    <View key={t.label} style={[styles.tileCell, { width: `${cellShare * span}%` }]}>
      <Pressable
        onPress={() => run(t)}
        disabled={t.disabled || isOff(t)}
        accessibilityRole="button"
        accessibilityLabel={t.label}
        accessibilityState={{ disabled: t.disabled || isOff(t) }}
        style={({ pressed }) => [styles.tile, isGuided(t) && styles.guided, pressed && styles.pressed, locked && styles.tileLocked, (t.disabled || isOff(t)) && styles.tileDisabled]}>
        {t.drawn === 'shapes' ? (
          <ShapesIcon size={22} color={t.destructive ? colors.danger : colors.text} />
        ) : t.drawn ? (
          <AlignIcon how={t.drawn} size={22} color={t.destructive ? colors.danger : colors.text} />
        ) : (
          <SymbolView name={t.icon} size={22} tintColor={t.destructive ? colors.danger : colors.text} />
        )}
        <Text style={[styles.tileText, t.destructive && { color: colors.danger }]} numberOfLines={1}>
          {t.label}
        </Text>
        {t.pro ? (
          <View style={[styles.proTag, styles.tileProTag]}>
            <Text style={styles.proTagText}>PRO</Text>
          </View>
        ) : null}
      </Pressable>
    </View>
  );
  const body = (
    <>
      {guided ? <TourTip index={guided.index} step={guided.step} /> : null}
      {header}
      {title && place?.kind !== 'window' ? <Text style={styles.title}>{title}</Text> : null}
      {banner}
      {tileRowsShown.length || moreRowsShown.length || wideTiles.length ? (
        <View style={styles.tiles}>
          {tileRowsShown.map((row, r) => (
            <View key={r} style={styles.tileRow}>
              {row.map((t) => tileButton(t))}
            </View>
          ))}
          {moreRowsShown.length ? (
            // Part of Pro, not yet unlocked: one tag over all of it (a line either side), not one on each.
            <View style={[styles.moreHead, !moreLocked && styles.moreHeadPlain]}>
              {moreLocked ? (
                <>
                  <View style={styles.moreLine} />
                  <View style={styles.proTag}>
                    <Text style={styles.proTagText}>PRO</Text>
                  </View>
                  <View style={styles.moreLine} />
                </>
              ) : null}
            </View>
          ) : null}
          {moreRowsShown.map((row, r) => (
            <View key={`more${r}`} style={styles.tileRow}>
              {row.map((t) => tileButton(t, 1, !!moreLocked))}
            </View>
          ))}
          {/* Each as wide as two tiles, but all of them side by side within the width. */}
          {wideTiles.length ? <View style={styles.tileRow}>{wideTiles.map((t) => tileButton(t, Math.min(2, 100 / cellShare / wideTiles.length)))}</View> : null}
        </View>
      ) : null}
      {actions.map((a, i) =>
        a.folder ? (
          // A group's header (as on the home screen): tapped, it opens or closes; the sheet stays.
          <Pressable
            key={`${i}:${a.label}`}
            onPress={a.onPress}
            accessibilityRole="button"
            accessibilityState={{ expanded: a.folder.open }}
            accessibilityLabel={`${a.label}, group of ${a.folder.count}`}
            style={({ pressed }) => [styles.folder, pressed && styles.pressed]}>
            <Text style={styles.folderChevron}>{a.folder.open ? '▾' : '▸'}</Text>
            <Text style={styles.folderName} numberOfLines={1}>
              {a.label}
            </Text>
            <Text style={styles.folderCount}>{a.folder.count}</Text>
          </Pressable>
        ) : (
        <Fragment key={`${i}:${a.label}`}>
        <Pressable
          onPress={() => run(a)}
          disabled={isOff(a)}
          accessibilityRole="button"
          accessibilityState={{ disabled: isOff(a) }}
          style={({ pressed }) => [styles.action, a.groupStart && styles.groupStart, a.inFolder && styles.inFolder, isGuided(a) && styles.guided, pressed && styles.pressed, isOff(a) && styles.tileDisabled]}>
          <Text style={[styles.actionText, a.destructive && { color: colors.danger }]}>{a.label}</Text>
          {a.pro ? (
            <View style={styles.proTagSpot}>
              <View style={styles.proTag}>
                <Text style={styles.proTagText}>PRO</Text>
              </View>
            </View>
          ) : null}
        </Pressable>
        </Fragment>
        ),
      )}
      {closeLabel ? (
        <Pressable
          onPress={onClose}
          accessibilityRole="button"
          style={({ pressed }) => [styles.action, styles.cancel, pressed && styles.pressed]}>
          <Text style={[styles.actionText, { fontWeight: '600' }]}>{closeLabel}</Text>
        </Pressable>
      ) : null}
    </>
  );

  const modal = (children: ReactNode) => (
    <Modal
      visible={mounted}
      transparent
      // Animated here instead: the system's slide would carry the backdrop up with the sheet.
      animationType="none"
      supportedOrientations={ALL_ORIENTATIONS}
      onRequestClose={onClose}
      // After the slide away has finished and the modal has gone: iOS can now show another one.
      onDismiss={() => {
        const next = pending.current;
        pending.current = null;
        next?.();
        after.run();
      }}>
      {children}
      {overlay}
    </Modal>
  );
  // At most MENU_SHARE of the screen (the rest scrolls), so what it's changing stays in sight.
  const room = Math.min(screenHeight - insets.top - insets.bottom - 16, Math.round(screenHeight * MENU_SHARE));

  if (place?.kind === 'window' && winSpot) {
    const { x, y } = winSpot;
    const w = winW;
    spotBox.set({ x, y, w, h: winH, onPlace });
    return modal(
      <>
        {/* Nothing darkened: a tap anywhere else closes it. */}
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" />
        <Animated.View
          onLayout={(e) => measure(e.nativeEvent.layout.height)}
          style={[
            styles.window,
            { left: x, top: y, width: w, maxHeight: room },
            {
              opacity: measured ? progress : 0,
              transform: [...pan.getTranslateTransform(), { scale: progress.interpolate({ inputRange: [0, 1], outputRange: [0.94, 1] }) }],
            },
          ]}>
          <View {...windowTouches.panHandlers} style={styles.windowHead}>
            <Text style={styles.windowTitle} numberOfLines={1}>
              {title ?? ''}
            </Text>
          </View>
          <ScrollView
            bounces={false}
            keyboardShouldPersistTaps="handled"
            style={styles.windowScroll}
            contentContainerStyle={styles.windowContent}
            scrollIndicatorInsets={{ bottom: WINDOW_RADIUS }}>
            {body}
          </ScrollView>
          {/* The grip: it can be moved (as a window's corner, or a zone's). */}
          <View {...windowTouches.panHandlers} style={styles.gripSpot} hitSlop={10}>
            <View style={styles.grip} />
          </View>
        </Animated.View>
      </>,
    );
  }

  if (place?.kind === 'drop' || place?.kind === 'center') {
    // From the top, in the middle, staying where it is; or (center) in the middle of the screen, fading in.
    const w = Math.min(DROP_W, screenWidth - 32);
    // Under the top right corner (where the menu's three lines are), or in the middle.
    const left = place.kind === 'drop' && place.corner === 'right' ? screenWidth - w - 16 : (screenWidth - w) / 2;
    const centered = place.kind === 'center';
    const top = centered ? Math.max(insets.top + 8, (screenHeight - sheetHeight) / 2) : insets.top + 8;
    return modal(
      <>
        <Animated.View style={[StyleSheet.absoluteFill, !props.clear && styles.backdropLight, { opacity: progress }]}>
          <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close" />
        </Animated.View>
        <Animated.View
          onLayout={(e) => measure(e.nativeEvent.layout.height)}
          style={[
            styles.drop,
            { top, left, width: w, maxHeight: room },
            centered
              ? // (Unseen till it's measured, so it doesn't show at the wrong height first.)
                { opacity: measured ? progress : 0, transform: [{ scale: progress.interpolate({ inputRange: [0, 1], outputRange: [0.96, 1] }) }] }
              : { transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [-(sheetHeight + insets.top + 16), 0] }) }] },
          ]}>
          <ScrollView bounces={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content} scrollIndicatorInsets={{ top: SHEET_RADIUS, bottom: SHEET_RADIUS }}>
            {body}
          </ScrollView>
        </Animated.View>
      </>,
    );
  }

  return modal(
    // Lifts the sheet above the keyboard when the header contains a text field.
    <KeyboardAvoidingView style={[styles.screen, pad && styles.padScreen]} behavior="padding">
      <Animated.View style={[StyleSheet.absoluteFill, props.clear ? null : pad ? styles.backdropLight : styles.backdrop, { opacity: progress }]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close" />
      </Animated.View>
      <Animated.View
        onLayout={(e) => {
          measure(e.nativeEvent.layout.height);
          props.onSheetTop?.(e.nativeEvent.layout.y);
        }}
        style={[
          pad ? styles.padSheet : styles.sheet,
          { paddingBottom: insets.bottom + 8 },
          // An iPhone on its side (at a table): a sheet the whole width of it would stretch every row, so it's kept
          // to a phone's width, in the middle.
          sideways && { width: SIDEWAYS_W, alignSelf: 'center' },
          // An iPad's: the same width as the dropped panel (the table's settings), in the middle.
          pad && { width: Math.min(DROP_W, screenWidth - 32), alignSelf: 'center' },
          { transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [sheetHeight + (pad ? PAD_LIFT : 0), 0] }) }] },
        ]}>
        {/* Its scroll bar kept below the rounded corners, so it never shows outside them. */}
        <ScrollView bounces={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content} scrollIndicatorInsets={{ top: SHEET_RADIUS }}>
          {body}
        </ScrollView>
      </Animated.View>
    </KeyboardAvoidingView>,
  );
}

/** The most of the screen's height any menu takes (the rest of it scrolls): what it's changing stays in sight. */
export const MENU_SHARE = 0.4;

const styles = StyleSheet.create({
  // The sheet sits at the bottom, over a backdrop that covers the whole screen.
  screen: { flex: 1, justifyContent: 'flex-end' },
  backdrop: { backgroundColor: 'rgba(0,0,0,0.5)' },
  backdropLight: { backgroundColor: 'rgba(0,0,0,0.25)' },
  // A window (as the table's other options are, on iPad: see CardFocus's compact panel).
  window: {
    position: 'absolute',
    borderRadius: WINDOW_RADIUS,
    backgroundColor: '#08121a',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.25)',
    shadowColor: '#000',
    shadowOpacity: 0.4,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
  },
  windowHead: { alignItems: 'center', paddingVertical: 12, paddingHorizontal: 16 },
  windowTitle: { color: colors.text, fontSize: 15, fontWeight: '600', minHeight: 18 },
  windowScroll: { flexShrink: 1 },
  windowContent: { paddingHorizontal: 12, paddingBottom: 22, gap: 6 },
  gripSpot: { position: 'absolute', right: 0, bottom: 0, width: 30, height: 30 },
  grip: { position: 'absolute', right: 7, bottom: 7, width: 14, height: 14, borderRightWidth: 3, borderBottomWidth: 3, borderBottomRightRadius: 6, borderColor: 'rgba(255,255,255,0.85)' },
  // The table's settings, dropped from the top.
  drop: {
    position: 'absolute',
    backgroundColor: colors.surface,
    borderRadius: SHEET_RADIUS,
    shadowColor: '#000',
    shadowOpacity: 0.4,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
  },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: SHEET_RADIUS,
    borderTopRightRadius: SHEET_RADIUS,
    maxHeight: `${MENU_SHARE * 100}%` as `${number}%`,
  },
  // On iPad: lifted off the bottom edge, with the dropped panel's corners, shadow and backdrop.
  padScreen: { paddingBottom: PAD_LIFT },
  padSheet: {
    backgroundColor: colors.surface,
    borderRadius: SHEET_RADIUS,
    maxHeight: `${MENU_SHARE * 100}%` as `${number}%`,
    shadowColor: '#000',
    shadowOpacity: 0.4,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
  },
  content: { padding: 12, gap: 6 },
  title: { color: colors.textMuted, textAlign: 'center', fontSize: 13, marginVertical: 6 },
  action: {
    backgroundColor: colors.surfaceRaised,
    borderRadius: 10,
    paddingVertical: 14,
    alignItems: 'center',
  },
  cancel: { marginTop: 6 },
  groupStart: { marginTop: 10 },
  // A group's header, as on the home screen (a touch of gold), and the actions in it set in under it.
  folder: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 12,
    paddingHorizontal: 12,
    marginTop: 4,
    borderRadius: 10,
    backgroundColor: '#282620',
    borderWidth: 1,
    borderColor: '#695732',
  },
  folderChevron: { color: colors.accent, fontSize: 16, width: 14 },
  folderName: { flex: 1, color: colors.text, fontSize: 16, fontWeight: '700' },
  folderCount: { color: colors.textMuted, fontSize: 14 },
  inFolder: { marginLeft: 14 },
  // Part of Pro, not yet unlocked: a gold tag at the right end of the action.
  proTagSpot: { position: 'absolute', right: 12, top: 0, bottom: 0, justifyContent: 'center' },
  proTag: { backgroundColor: colors.accent, borderRadius: 6, paddingHorizontal: 7, paddingVertical: 2 },
  proTagText: { color: colors.accentText, fontSize: 11, fontWeight: '800', letterSpacing: 0.3 },
  // Each tile sits in a cell with a little padding all round, so the gaps between them stay even.
  tiles: { margin: -3 },
  tileRow: { flexDirection: 'row', justifyContent: 'center' },
  // Between the two grids: the PRO tag, a line either side (or, unlocked, just a little room).
  moreHead: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 6, paddingVertical: 8 },
  moreHeadPlain: { paddingVertical: 4 },
  moreLine: { flex: 1, height: StyleSheet.hairlineWidth, backgroundColor: 'rgba(255,255,255,0.25)' },
  tileCell: { padding: 3 },
  tile: {
    backgroundColor: colors.surfaceRaised,
    borderRadius: 10,
    paddingVertical: 11,
    alignItems: 'center',
    gap: 5,
  },
  tileDisabled: { opacity: 0.35 },
  tileLocked: { opacity: 0.45 },
  // On a tile: in its top right corner.
  tileProTag: { position: 'absolute', top: 4, right: 4, paddingHorizontal: 5, paddingVertical: 1 },
  tileText: { color: colors.text, fontSize: 12, fontWeight: '500' },
  pressed: { opacity: 0.7 },
  // The walkthrough's choice, ringed in gold.
  guided: { borderWidth: 2, borderColor: colors.accent },
  actionText: { color: colors.text, fontSize: 16 },
});
