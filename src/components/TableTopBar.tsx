import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import type { SymbolViewProps } from 'expo-symbols';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { uprightThen } from '../lib/phoneOrientation';
import { tourEvent, tourWaitingFor } from '../lib/tour';
import { colors } from '../theme';
import { Text } from './Text';
import { TourSpot } from './TourSpot';

/** What the table on screen offers its top bar: its name, its menu, and undo. */
export interface TableControls {
  title: string;
  canUndo: boolean;
  /** Cards are being dragged: then nothing in the bar does anything. */
  busy: boolean;
  /** Others' moves are being played back (online): nothing can be done till that's over. */
  replaying?: boolean;
  undo: () => void;
  /** Redo, for tables that have it: the undone change made again. */
  redo?: () => void;
  canRedo?: boolean;
  openMenu: () => void;
  /** Something covers the table (e.g. a search, with its own title and Close): the bar steps out of the way. */
  hidden?: boolean;
  /**
   * The table's tools, opened from a button in the bar (an iPhone turned on its side: no room for their tab), over
   * the middle of where their panel comes to rest (`centerX`, on screen).
   */
  tools?: { open: boolean; toggle: () => void; centerX: number };
  /** Room kept clear at the right, from the screen's edge (the table's eye is in the corner there). */
  rightRoom?: number;
  /** An online table's: the code to join it by, who's playing (and their colors), whether it's connected, and the slider through the moves, playing others' last (if it can). */
  online?: { code: string; players: { name: string; color: string; away: boolean; turn: boolean }[]; live: boolean; replay?: () => void };
}

/** Back to the screen before, or home if there isn't one (e.g. the app was reloaded straight onto the table). */
function goBack() {
  // (On a phone on its side, turned upright first: see uprightThen.)
  uprightThen(() => {
    // The walkthrough, heading for a table: straight home (not to the deck it came through), where it carries on.
    if (tourWaitingFor() === 'left-table' && router.canDismiss()) {
      router.dismissAll();
      tourEvent('left-table');
      return;
    }
    tourEvent('left-table');
    if (router.canGoBack()) router.back();
    else router.replace('/');
  });
}

/**
 * The play screen's top bar, floating over the felt: a round back button, the deck's name as a pill that
 * opens the table's menu, and a round undo button. Until the table has reported in, just the back button.
 */
export function TableTopBar({ controls }: { controls: TableControls | null }) {
  const insets = useSafeAreaInsets();
  if (controls?.hidden) return null;
  const online = controls?.online;
  // Beside the back button (or, where the tools' button is there, by undo).
  const replay = online ? (
    <RoundButton
      icon={{ ios: 'arrow.counterclockwise', android: 'replay', web: 'replay' }}
      label="Replay the last moves"
      onPress={() => online.replay?.()}
      disabled={!online.replay || !!controls?.busy}
    />
  ) : null;
  return (
    // Clear of the notch at either side too, on an iPhone turned on its side.
    <View style={[styles.bar, { paddingTop: insets.top + 6, paddingLeft: 12 + insets.left, paddingRight: controls?.rightRoom ?? 12 + insets.right }]}>
      <View style={styles.pair}>
        <TourSpot id="table.back">
          <RoundButton
            icon={{ ios: 'chevron.backward', android: 'arrow_back', web: 'arrow_back' }}
            label="Back"
            onPress={goBack}
            disabled={!!controls?.busy}
          />
        </TourSpot>
        {controls?.tools ? null : replay}
      </View>
      {controls?.tools ? (
        // On an iPhone turned on its side: the tools' button, a pill like the bar's others, in line with them and
        // over the middle of the panel it opens (on the left).
        <Pressable
          onPress={controls.tools.toggle}
          disabled={controls.busy}
          accessibilityRole="button"
          accessibilityLabel={controls.tools.open ? 'Hide tools' : 'Show tools'}
          hitSlop={8}
          style={({ pressed }) => [
            styles.glass,
            styles.toolsPill,
            { left: controls.tools!.centerX - TOOLS_PILL_W / 2, top: insets.top + 6 },
            pressed && styles.pressed,
            controls.busy && styles.disabled,
          ]}>
          <SymbolView
            name={controls.tools.open ? { ios: 'chevron.left', android: 'chevron_left', web: 'chevron_left' } : { ios: 'wrench.and.screwdriver', android: 'build', web: 'build' }}
            size={17}
            weight="semibold"
            tintColor={colors.text}
          />
        </Pressable>
      ) : null}
      {controls ? (
        // (Clear of the tools' button, when there is one.)
        <View style={[styles.middle, controls.tools && { marginLeft: Math.max(0, controls.tools.centerX + TOOLS_PILL_W / 2 + 12 - (12 + insets.left + SIZE + 12)) }]}>
          <TourSpot id="table.title" style={styles.titleSpot}>
            <Pressable
              onPress={controls.openMenu}
              disabled={controls.busy}
              accessibilityRole="button"
              accessibilityLabel={`${controls.title}, table options`}
              hitSlop={6}
              style={({ pressed }) => [styles.glass, styles.title, pressed && styles.pressed, controls.busy && styles.disabled]}>
              <View style={styles.shrink}>
                <View style={styles.titleRow}>
                  <Text style={[styles.titleText, online && styles.titleTextOnline]} numberOfLines={1}>
                    {controls.title}
                  </Text>
                  <SymbolView name={{ ios: 'chevron.down', android: 'expand_more', web: 'expand_more' }} size={12} weight="semibold" tintColor={colors.text} />
                </View>
                {/* Online: who's playing under its name, in their colors (just the first letters of three or more names). */}
                {online && online.live && online.players.length > 1 ? (
                  <View style={[styles.onlineRow, styles.players]} accessible accessibilityLabel={`Playing: ${online.players.map((p) => p.name).join(', ')}`}>
                    {online.players.map((p, i) => (
                      <View key={i} style={[styles.player, p.away && styles.away, p.turn && [styles.turn, { backgroundColor: p.color }]]}>
                        {p.turn ? null : <View style={[styles.playerDot, { backgroundColor: p.color }]} />}
                        <Text style={[styles.code, p.turn && styles.turnText]} numberOfLines={1}>
                          {online.players.length > 2 ? [...p.name].slice(0, 4).join('') : p.name}
                        </Text>
                      </View>
                    ))}
                  </View>
                ) : online ? (
                  // Alone (so far): its code, and a dot for whether it's connected.
                  <View style={styles.onlineRow}>
                    <View style={[styles.dot, !online.live && styles.dotOff]} />
                    <Text style={styles.code} numberOfLines={1}>
                      {online.live ? online.code : 'Connecting…'}
                    </Text>
                  </View>
                ) : null}
              </View>
            </Pressable>
          </TourSpot>
        </View>
      ) : (
        <View />
      )}
      {controls ? (
        <View style={styles.pair}>
          {controls.tools ? replay : null}
          <TourSpot id="table.undo">
            <RoundButton
              icon={{ ios: 'arrow.uturn.backward', android: 'undo', web: 'undo' }}
              label="Undo"
              onPress={controls.undo}
              disabled={!controls.canUndo || controls.busy}
            />
          </TourSpot>
          {controls.redo ? (
            <RoundButton
              icon={{ ios: 'arrow.uturn.forward', android: 'redo', web: 'redo' }}
              label="Redo"
              onPress={controls.redo}
              disabled={!controls.canRedo || controls.busy}
            />
          ) : null}
        </View>
      ) : (
        <View style={styles.round} />
      )}
    </View>
  );
}

function RoundButton({
  icon,
  label,
  onPress,
  onLongPress,
  disabled,
}: {
  icon: SymbolViewProps['name'];
  label: string;
  onPress: () => void;
  onLongPress?: () => void;
  disabled?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={onLongPress ? 'Hold to choose a player' : undefined}
      accessibilityState={{ disabled }}
      hitSlop={8}
      style={({ pressed }) => [styles.glass, styles.round, pressed && styles.pressed, disabled && styles.disabled]}>
      <SymbolView name={icon} size={17} weight="semibold" tintColor={colors.text} />
    </Pressable>
  );
}

const SIZE = 38;
const TOOLS_PILL_W = 64;

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingHorizontal: 12,
    paddingBottom: 6,
  },
  // Translucent dark glass over the felt, with a faint rim.
  glass: {
    backgroundColor: 'rgba(8,18,26,0.55)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.22)',
  },
  pair: { flexDirection: 'row', gap: 8 },
  middle: { flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: 8 },
  // The table's tools' button (an iPhone turned on its side): a pill, as tall as the bar's round buttons.
  toolsPill: { position: 'absolute', width: TOOLS_PILL_W, height: SIZE, borderRadius: SIZE / 2, alignItems: 'center', justifyContent: 'center' },
  round: { width: SIZE, height: SIZE, borderRadius: SIZE / 2, alignItems: 'center', justifyContent: 'center' },
  title: {
    flexShrink: 1,
    height: SIZE,
    borderRadius: SIZE / 2,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
  },
  shrink: { flexShrink: 1 },
  titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  titleTextOnline: { fontSize: 14, lineHeight: 17 },
  onlineRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5 },
  players: { gap: 8 },
  player: { flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: 4 },
  // Not here just now; and whose turn it is.
  away: { opacity: 0.4 },
  turn: { borderRadius: 7, paddingHorizontal: 6 },
  turnText: { color: '#0c151c', fontWeight: '800' },
  playerDot: { width: 8, height: 8, borderRadius: 4 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#5fd08a' },
  dotOff: { backgroundColor: colors.accent },
  code: { color: 'rgba(255,255,255,0.72)', fontSize: 11, lineHeight: 13, fontWeight: '500' },
  // Lets the name shrink to fit, as the pill itself did before it was wrapped.
  titleSpot: { flexShrink: 1 },
  titleText: { color: colors.text, fontSize: 15, fontWeight: '600', flexShrink: 1 },
  pressed: { opacity: 0.7 },
  disabled: { opacity: 0.35 },
});
