// What others have changed on an online table, marked till it's been seen: a ring round each thing, in their color,
// and an arrow at the screen's edge for whatever's out of view.
import { SymbolView } from 'expo-symbols';
import { useEffect, useRef, useState } from 'react';
import { AppState, Pressable, StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import type { SharedValue } from 'react-native-reanimated';

import { offEdge } from '../lib/online/changes';
import type { Mark, Space } from '../lib/online/changes';
import { prefersReducedMotion } from './CardView';
import { Text } from './Text';

/** Each seat's color. (None's gold: that's for what's picked out.) */
const SEAT_COLORS = ['#4aa8ff', '#ff6b81', '#5fd08a', '#b98cff'];
export const seatColor = (seat: number) => SEAT_COLORS[seat % SEAT_COLORS.length];

/** A mark, and where what it's on lies on the table (its middle, size and turn). */
export interface MarkOn {
  mark: Mark;
  x: number;
  y: number;
  w: number;
  h: number;
  angle: number;
}

export interface LiveCamera {
  a: SharedValue<number>;
  b: SharedValue<number>;
  x: SharedValue<number>;
  y: SharedValue<number>;
}

/** This many or more things changed by one move (laid out in a grid, say) get one box round them all. */
const GROUP_MIN = 4;

/** The move a mark's from (its id is `<stamp>:<key>`). */
const moveOf = (on: MarkOn) => `${on.mark.seat}:${on.mark.id.slice(0, on.mark.id.indexOf(':'))}`;

/** The moves that changed so many things that they're boxed together. */
export function groupedMoves(marks: MarkOn[]): Set<string> {
  const counts = new Map<string, number>();
  for (const on of marks) if (!on.mark.gone) counts.set(moveOf(on), (counts.get(moveOf(on)) ?? 0) + 1);
  return new Set([...counts].filter(([, n]) => n >= GROUP_MIN).map(([move]) => move));
}
export const isGrouped = (on: MarkOn, groups: Set<string>) => !on.mark.gone && groups.has(moveOf(on));

/** The rings to draw: one for each thing, except a box round each move's many things. */
function rings(marks: MarkOn[]): MarkOn[] {
  const groups = groupedMoves(marks);
  const boxes = new Map<string, { on: MarkOn; l: number; r: number; t: number; b: number }>();
  const out: MarkOn[] = [];
  for (const on of marks) {
    if (!isGrouped(on, groups)) {
      out.push(on);
      continue;
    }
    // Its corners, turned as it is.
    const rad = (on.angle * Math.PI) / 180;
    const hw = (Math.abs(Math.cos(rad)) * on.w + Math.abs(Math.sin(rad)) * on.h) / 2;
    const hh = (Math.abs(Math.sin(rad)) * on.w + Math.abs(Math.cos(rad)) * on.h) / 2;
    const box = boxes.get(moveOf(on));
    if (!box) boxes.set(moveOf(on), { on, l: on.x - hw, r: on.x + hw, t: on.y - hh, b: on.y + hh });
    else Object.assign(box, { l: Math.min(box.l, on.x - hw), r: Math.max(box.r, on.x + hw), t: Math.min(box.t, on.y - hh), b: Math.max(box.b, on.y + hh) });
  }
  for (const { on, l, r, t, b } of boxes.values()) out.push({ mark: on.mark, x: (l + r) / 2, y: (t + b) / 2, w: r - l, h: b - t, angle: 0 });
  return out;
}

/** In view this long, something's been seen. */
const SEEN_MS = 2000;
const CHECK_MS = 250;
/** A ring's never smaller than this on screen, and goes this far round what it's on. */
const RING_MIN = 44;
const RING_ROOM = 6;
/** An arrow's size, and how far it keeps from the screen's sides (clear of the tools' tab) and top (of the status). */
const ARROW_H = 44;
const ARROW_W = 60;
const ARROW_SIDE = 36;
const ARROW_TOP = 36;

interface Arrow {
  edge: keyof Space;
  /** Where along its edge, on screen. */
  along: number;
  count: number;
  color: string;
  /** The nearest thing that way, on the table. */
  to: { x: number; y: number };
}

const CHEVRONS = {
  left: { ios: 'chevron.left', android: 'chevron_left', web: 'chevron_left' },
  right: { ios: 'chevron.right', android: 'chevron_right', web: 'chevron_right' },
  top: { ios: 'chevron.up', android: 'expand_less', web: 'expand_less' },
  bottom: { ios: 'chevron.down', android: 'expand_more', web: 'expand_more' },
} as const;

interface Props {
  marks: MarkOn[];
  camera: LiveCamera;
  space: Space;
  /** Something covers the table: nothing's being seen. */
  covered: boolean;
  /** Marks that have been seen, by id. */
  onSeen: (ids: string[]) => void;
  /** An arrow tapped: to see this point on the table. */
  onGo: (at: { x: number; y: number }) => void;
}

export function OnlineMarks(props: Props) {
  const { marks, camera, space, covered, onGo } = props;
  const [arrows, setArrows] = useState<Arrow[]>([]);
  const latest = useRef(props);
  useEffect(() => {
    latest.current = props;
  });
  /** How long each mark's been in view. */
  const seen = useRef(new Map<string, number>());
  const any = marks.length > 0;
  useEffect(() => {
    if (!any) return;
    const times = seen.current;
    const check = () => {
      const now = latest.current;
      const a = now.camera.a.get();
      const b = now.camera.b.get();
      const tx = now.camera.x.get();
      const ty = now.camera.y.get();
      const done: string[] = [];
      const off = new Map<keyof Space, { on: MarkOn; x: number; y: number }[]>();
      const watching = !now.covered && AppState.currentState === 'active';
      for (const on of now.marks) {
        const at = { x: a * on.x - b * on.y + tx, y: b * on.x + a * on.y + ty };
        const edge = offEdge(at, now.space);
        if (edge) off.set(edge, [...(off.get(edge) ?? []), { on, ...at }]);
        else if (watching) {
          const ms = (times.get(on.mark.id) ?? 0) + CHECK_MS;
          times.set(on.mark.id, ms);
          if (ms >= SEEN_MS) done.push(on.mark.id);
        }
      }
      const mid = { x: (now.space.left + now.space.right) / 2, y: (now.space.top + now.space.bottom) / 2 };
      const next = [...off].map(([edge, all]): Arrow => {
        const upright = edge === 'left' || edge === 'right';
        const nearest = all.reduce((p, q) => (Math.hypot(q.x - mid.x, q.y - mid.y) < Math.hypot(p.x - mid.x, p.y - mid.y) ? q : p));
        const [lo, hi] = upright ? [now.space.top, now.space.bottom - ARROW_H] : [now.space.left + ARROW_SIDE, now.space.right - ARROW_SIDE - ARROW_W];
        const along = Math.round(Math.max(lo, Math.min(hi, upright ? nearest.y - ARROW_H / 2 : nearest.x - ARROW_W / 2)));
        return { edge, along, count: all.length, color: seatColor(nearest.on.mark.seat), to: { x: nearest.on.x, y: nearest.on.y } };
      });
      setArrows((was) => (JSON.stringify(was) === JSON.stringify(next) ? was : next));
      if (done.length) {
        for (const id of done) times.delete(id);
        now.onSeen(done);
      }
    };
    const timer = setInterval(check, CHECK_MS);
    return () => {
      clearInterval(timer);
      times.clear();
      setArrows([]);
    };
  }, [any]);

  if (!any || covered) return null;
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
      {rings(marks).map((on) => (
        <Ring key={`${on.mark.id}:${Math.round(on.w)}:${Math.round(on.h)}`} on={on} camera={camera} space={space} />
      ))}
      {arrows.map((arrow) => (
        <Pressable
          key={arrow.edge}
          onPress={() => onGo(arrow.to)}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel={`${arrow.count} changed off screen. Go there.`}
          style={({ pressed }) => [
            styles.arrow,
            { borderColor: arrow.color },
            arrow.edge === 'left' && { left: space.left + ARROW_SIDE, top: arrow.along },
            arrow.edge === 'right' && { left: space.right - ARROW_SIDE - ARROW_W, top: arrow.along },
            arrow.edge === 'top' && { top: space.top + ARROW_TOP, left: arrow.along },
            arrow.edge === 'bottom' && { top: space.bottom - ARROW_H - 8, left: arrow.along },
            pressed && styles.pressed,
          ]}>
          <SymbolView name={CHEVRONS[arrow.edge]} size={14} weight="bold" tintColor={arrow.color} />
          <Text style={styles.count}>{arrow.count}</Text>
        </Pressable>
      ))}
    </View>
  );
}

/** A ring round something on the table, drawn on screen (so it's never too small to see), following the camera. */
function Ring({ on, camera, space }: { on: MarkOn; camera: LiveCamera; space: Space }) {
  const { x, y, w, h, angle } = on;
  const { left, right, top, bottom } = space;
  const pulse = useSharedValue(1);
  useEffect(() => {
    if (!prefersReducedMotion()) pulse.set(withRepeat(withTiming(0.45, { duration: 600 }), -1, true));
  }, [pulse]);
  const style = useAnimatedStyle(() => {
    const a = camera.a.value;
    const b = camera.b.value;
    const zoom = Math.hypot(a, b);
    const sx = a * x - b * y + camera.x.value;
    const sy = b * x + a * y + camera.y.value;
    const width = Math.max(RING_MIN, w * zoom + RING_ROOM * 2);
    const height = Math.max(RING_MIN, h * zoom + RING_ROOM * 2);
    return {
      // (Nothing over the hand or the top bar.)
      opacity: sx < left || sx > right || sy < top || sy > bottom ? 0 : pulse.value,
      width,
      height,
      transform: [{ translateX: sx - width / 2 }, { translateY: sy - height / 2 }, { rotate: `${angle + (Math.atan2(b, a) * 180) / Math.PI}deg` }],
    };
  });
  const color = seatColor(on.mark.seat);
  return <Animated.View pointerEvents="none" style={[styles.ring, { borderColor: color, boxShadow: `0px 0px 10px ${color}` }, style]} />;
}

/** On the table: a faint line from where something was to where it is. */
export function Trail({ on }: { on: MarkOn }) {
  const from = on.mark.from;
  if (!from || on.mark.gone) return null;
  const dx = on.x - from.x;
  const dy = on.y - from.y;
  const length = Math.hypot(dx, dy);
  if (length < 20) return null;
  return (
    <View
      pointerEvents="none"
      style={[
        styles.trail,
        {
          left: (on.x + from.x) / 2 - length / 2,
          top: (on.y + from.y) / 2 - 3,
          width: length,
          backgroundColor: seatColor(on.mark.seat),
          transform: [{ rotate: `${Math.atan2(dy, dx)}rad` }],
        },
      ]}
    />
  );
}

const styles = StyleSheet.create({
  ring: { position: 'absolute', left: 0, top: 0, borderWidth: 3, borderRadius: 12 },
  trail: { position: 'absolute', height: 6, borderRadius: 3, opacity: 0.4 },
  arrow: {
    position: 'absolute',
    width: ARROW_W,
    height: ARROW_H,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    borderRadius: ARROW_H / 2,
    borderWidth: 2,
    backgroundColor: 'rgba(8,18,26,0.85)',
  },
  pressed: { opacity: 0.7 },
  count: { color: '#fff', fontSize: 15, fontWeight: '700' },
});
