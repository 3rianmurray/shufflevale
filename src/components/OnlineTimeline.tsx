// The slider through an online table's moves (the replay button held): drag along it, or step one at a time, and the
// table shows how it was after each move, with who made it and what it was. Play goes on from there by itself.

import { SymbolView } from 'expo-symbols';
import { useState } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';

import * as haptics from '../lib/haptics';
import { colors } from '../theme';
import { seatColor } from './OnlineMarks';
import { Text } from './Text';

const IS_PAD = Platform.OS === 'ios' && Platform.isPad;
const THUMB = 26;

export function OnlineTimeline({
  bottom,
  step,
  count,
  seat,
  who,
  what,
  when,
  playing,
  onSeek,
  onPlay,
  onList,
  onClose,
}: {
  /** How far up from the bottom of the screen. */
  bottom: number;
  /** The move shown (-1: before them all), and how many there are. */
  step: number;
  count: number;
  seat?: number;
  who: string;
  what: string;
  when: string;
  playing: boolean;
  /** Gone to a move: `settled` once the finger's off the slider. */
  onSeek: (step: number, settled: boolean) => void;
  onPlay: () => void;
  onList: () => void;
  onClose: () => void;
}) {
  const [width, setWidth] = useState(0);
  /** Where along it the finger is, while dragging (so the thumb follows the finger, not just the steps). */
  const [dragX, setDragX] = useState<number | null>(null);
  /** The move last gone to, while dragging (the step shown may not have caught up yet). */
  const [last] = useState(() => {
    let at = step;
    return { get: () => at, set: (s: number) => void (at = s) };
  });
  const span = Math.max(1, width - THUMB);
  // Before them all, then each move: count + 1 places.
  const stepAt = (x: number) => Math.round((Math.max(0, Math.min(span, x - THUMB / 2)) / span) * count) - 1;
  const xOf = (s: number) => ((s + 1) / Math.max(1, count)) * span;
  const go = (x: number, settled: boolean) => {
    const s = stepAt(x);
    if (s !== last.get()) haptics.tick();
    if (s !== last.get() || settled) onSeek(s, settled);
    last.set(s);
  };
  const pan = Gesture.Pan()
    .runOnJS(true)
    .minDistance(0)
    .onBegin((e) => {
      last.set(step);
      setDragX(e.x);
      go(e.x, false);
    })
    .onUpdate((e) => {
      setDragX(e.x);
      go(e.x, false);
    })
    .onFinalize((e) => {
      setDragX(null);
      go(e.x, true);
    });
  const thumbX = dragX !== null ? Math.max(0, Math.min(span, dragX - THUMB / 2)) : xOf(step);
  const by = (n: number) => {
    const s = Math.max(-1, Math.min(count - 1, step + n));
    if (s === step) return;
    haptics.tick();
    onSeek(s, true);
  };
  const atEnd = step >= count - 1;

  return (
    <View style={[styles.panel, { bottom }]} pointerEvents="box-none">
      <View style={styles.card}>
        <View style={styles.top}>
          <View style={[styles.dot, { backgroundColor: seat === undefined ? 'transparent' : seatColor(seat) }]} />
          <View style={styles.words}>
            <Text style={styles.what} numberOfLines={2}>
              {who ? <Text style={styles.who}>{who} </Text> : null}
              {what}
            </Text>
            <Text style={styles.when}>
              {step + 1} of {count}
              {when ? ` · ${when}` : ''}
            </Text>
          </View>
          <Pressable onPress={onClose} hitSlop={10} style={({ pressed }) => [styles.close, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel="Close">
            <SymbolView name={{ ios: 'xmark', android: 'close', web: 'close' }} size={16} tintColor={colors.textMuted} />
          </Pressable>
        </View>

        <GestureDetector gesture={pan}>
          <View style={styles.track} onLayout={(e) => setWidth(e.nativeEvent.layout.width)} accessibilityRole="adjustable" accessibilityLabel="Moves" accessibilityValue={{ min: 0, max: count, now: step + 1 }}>
            <View style={styles.rail} />
            <View style={[styles.filled, { width: thumbX + THUMB / 2 }]} />
            {/* A tick for each move (when there's room), in its player's color. */}
            {width && count <= span / 4 ? <Ticks count={count} span={span} /> : null}
            <View style={[styles.thumb, { left: thumbX, borderColor: seat === undefined ? colors.text : seatColor(seat) }]} />
          </View>
        </GestureDetector>

        <View style={styles.buttons}>
          <Round icon={{ ios: 'list.bullet', android: 'list', web: 'list' }} label="List of moves" onPress={onList} />
          <Round icon={{ ios: 'backward.end.fill', android: 'skip_previous', web: 'skip_previous' }} label="Back one move" onPress={() => by(-1)} disabled={step < 0} />
          <Round
            icon={playing ? { ios: 'pause.fill', android: 'pause', web: 'pause' } : { ios: 'play.fill', android: 'play_arrow', web: 'play_arrow' }}
            label={playing ? 'Pause' : atEnd ? 'Play from the start' : 'Play'}
            onPress={() => {
              haptics.tick();
              onPlay();
            }}
            big
          />
          <Round icon={{ ios: 'forward.end.fill', android: 'skip_next', web: 'skip_next' }} label="On one move" onPress={() => by(1)} disabled={atEnd} />
        </View>
      </View>
    </View>
  );
}

function Ticks({ count, span }: { count: number; span: number }) {
  return Array.from({ length: count }, (_, i) => <View key={i} style={[styles.tick, { left: THUMB / 2 + ((i + 1) / count) * span - 1 }]} />);
}

function Round({ icon, label, onPress, disabled, big }: { icon: React.ComponentProps<typeof SymbolView>['name']; label: string; onPress: () => void; disabled?: boolean; big?: boolean }) {
  const size = big ? 52 : 44;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [styles.round, { width: size, height: size, borderRadius: size / 2 }, big && styles.big, (pressed || disabled) && styles.pressed, disabled && { opacity: 0.35 }]}
      accessibilityRole="button"
      accessibilityLabel={label}>
      <SymbolView name={icon} size={big ? 22 : 18} tintColor={big ? '#08121a' : colors.text} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  panel: { position: 'absolute', left: 0, right: 0, alignItems: 'center', paddingHorizontal: 12 },
  card: {
    width: '100%',
    maxWidth: IS_PAD ? 560 : 460,
    backgroundColor: 'rgba(8,18,26,0.94)',
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 10,
    gap: 6,
    shadowColor: '#000',
    shadowOpacity: 0.4,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
  },
  top: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44 },
  dot: { width: 12, height: 12, borderRadius: 6 },
  words: { flex: 1 },
  what: { color: colors.text, fontSize: IS_PAD ? 18 : 16 },
  who: { color: colors.text, fontSize: IS_PAD ? 18 : 16, fontWeight: '800' },
  when: { color: colors.textMuted, fontSize: 13, marginTop: 2 },
  close: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.08)' },
  track: { height: 40, justifyContent: 'center' },
  rail: { position: 'absolute', left: THUMB / 2, right: THUMB / 2, height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.18)' },
  filled: { position: 'absolute', left: THUMB / 2, height: 6, borderRadius: 3, backgroundColor: colors.accent },
  tick: { position: 'absolute', width: 2, height: 12, borderRadius: 1, backgroundColor: 'rgba(255,255,255,0.35)' },
  thumb: { position: 'absolute', width: THUMB, height: THUMB, borderRadius: THUMB / 2, backgroundColor: colors.text, borderWidth: 4 },
  buttons: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 18 },
  round: { alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.1)' },
  big: { backgroundColor: colors.text },
  pressed: { opacity: 0.6 },
});
