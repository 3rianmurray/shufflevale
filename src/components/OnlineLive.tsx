// What players see of one another as it happens on an online table (see lib/online/live): things being dragged, where
// they're pointing, their reactions, and what they're peeking at; and the button to point and react with.
import { SymbolView } from 'expo-symbols';
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { Image, Pressable, StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import * as haptics from '../lib/haptics';
import type { Space } from '../lib/online/changes';
import type { Dragged } from '../lib/online/live';
import { REACTION_MS, useLive } from '../lib/online/liveStore';
import { REACTIONS } from '../lib/online/reactions';
import type { ReactionKind } from '../lib/online/reactions';
import { sendLive } from '../lib/online/room';
import { colors } from '../theme';
import { seatColor } from './OnlineMarks';
import type { LiveCamera } from './OnlineMarks';
import { Text } from './Text';

/** How often a finger's place is sent, and how long what's shown takes to glide to it. */
export const LIVE_MS = 100;
const GLIDE = { duration: 130, easing: Easing.linear };
/** Sent again this often though it hasn't moved, so it isn't taken for over. */
export const STILL_MS = 1000;

/** What others are dragging, on the table. `draw` gives how each looks at the middle of nowhere, and how it's turned there. */
export function LiveDrags({ id, mine, draw }: { id: string; mine: Set<string>; draw: (thing: Dragged) => { node: ReactNode; turn: number } | null }) {
  const { drags, dropped } = useLive(id);
  const all = [...Object.entries(dropped).flatMap(([seat, ds]) => ds.map((d) => [seat, d] as const)), ...Object.entries(drags)];
  return (
    <>
      {all.flatMap(([seat, d]) =>
        // (Not what's being dragged here too, as both took hold of it at once.)
        d.things.filter((t) => !mine.has(t.key) && !d.hide.some((iid) => t.key === 'c' && mine.has(iid))).map((t) => <LiveThing key={`${seat}:${t.key}:${t.cards?.map((c) => `${c.iid}${c.faceUp}`).join() ?? ''}`} thing={t} draw={draw} />),
      )}
    </>
  );
}

function LiveThing({ thing, draw }: { thing: Dragged; draw: (thing: Dragged) => { node: ReactNode; turn: number } | null }) {
  // Drawn once: from then on, only where it is changes.
  const [look] = useState(() => draw(thing));
  const x = useSharedValue(thing.x);
  const y = useSharedValue(thing.y);
  const angle = useSharedValue(thing.angle);
  const [turned] = useState(() => {
    const box = { angle: thing.angle };
    // The short way round, from the last.
    return (to: number) => (box.angle += ((((to - box.angle + 180) % 360) + 360) % 360) - 180);
  });
  useEffect(() => {
    x.set(withTiming(thing.x, GLIDE));
    y.set(withTiming(thing.y, GLIDE));
    angle.set(withTiming(turned(thing.angle), GLIDE));
  }, [thing.x, thing.y, thing.angle, x, y, angle, turned]);
  const base = look?.turn ?? 0;
  const style = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }, { translateY: y.value }, { rotate: `${angle.value - base}deg` }] }));
  return look ? (
    <Animated.View pointerEvents="none" style={[styles.nowhere, style]}>
      {look.node}
    </Animated.View>
  ) : null;
}

/** Something over a point on the table, always upright and the same size; held at the screen's edge if it's out of view. */
function OverTable({ at, camera, space, children }: { at: { x: number; y: number }; camera: LiveCamera; space: Space; children: ReactNode }) {
  const x = useSharedValue(at.x);
  const y = useSharedValue(at.y);
  useEffect(() => {
    x.set(withTiming(at.x, GLIDE));
    y.set(withTiming(at.y, GLIDE));
  }, [at.x, at.y, x, y]);
  const { left, right, top, bottom } = space;
  const style = useAnimatedStyle(() => {
    const sx = camera.a.value * x.value - camera.b.value * y.value + camera.x.value;
    const sy = camera.b.value * x.value + camera.a.value * y.value + camera.y.value;
    return {
      transform: [{ translateX: Math.max(left + EDGE, Math.min(right - EDGE, sx)) }, { translateY: Math.max(top + EDGE, Math.min(bottom - EDGE, sy)) }],
    };
  });
  return (
    <Animated.View pointerEvents="none" style={[styles.nowhere, style]}>
      {children}
    </Animated.View>
  );
}
const EDGE = 32;

/** Over the table: where players are pointing, their reactions, and what they're peeking at. */
export function LiveOver({
  id,
  camera,
  space,
  name,
  spotOf,
}: {
  id: string;
  camera: LiveCamera;
  space: Space;
  name: (seat: number) => string;
  spotOf: (stack: string) => { x: number; y: number } | undefined;
}) {
  const { points, reactions, peeks } = useLive(id);
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      {Object.entries(peeks).map(([seat, stack]) => {
        const at = spotOf(stack);
        return at ? (
          <OverTable key={`peek:${seat}`} at={at} camera={camera} space={space}>
            <View style={[styles.eye, { backgroundColor: seatColor(+seat) }]}>
              <SymbolView name={{ ios: 'eye.fill', android: 'visibility', web: 'visibility' }} size={16} tintColor="#0c151c" />
            </View>
          </OverTable>
        ) : null;
      })}
      {Object.entries(points).map(([seat, at]) => (
        <OverTable key={`point:${seat}`} at={at} camera={camera} space={space}>
          <Ring color={seatColor(+seat)} />
          <Tag color={seatColor(+seat)} name={name(+seat)} />
        </OverTable>
      ))}
      {reactions.map((r) => {
        const kind = REACTIONS.find((k) => k.key === r.r);
        if (!kind) return null;
        if (r.x !== undefined && r.y !== undefined) {
          return (
            <OverTable key={r.id} at={{ x: r.x, y: r.y }} camera={camera} space={space}>
              <Reaction kind={kind} size={64} />
            </OverTable>
          );
        }
        // By their name, at the top.
        return (
          <View key={r.id} style={[styles.nowhere, { left: (space.left + space.right) / 2 + (r.seat - 1.5) * 76, top: space.top + 46 }]}>
            <Reaction kind={kind} size={56} />
            <Tag color={seatColor(r.seat)} name={name(r.seat)} />
          </View>
        );
      })}
    </View>
  );
}

function Tag({ color, name }: { color: string; name: string }) {
  return (
    <View style={styles.tagAt}>
      <View style={[styles.tag, { backgroundColor: color }]}>
        <Text style={styles.tagText} numberOfLines={1}>
          {name}
        </Text>
      </View>
    </View>
  );
}

const RING = 52;
function Ring({ color }: { color: string }) {
  const t = useSharedValue(0);
  useEffect(() => {
    t.set(withRepeat(withTiming(1, { duration: 900, easing: Easing.out(Easing.quad) }), -1));
  }, [t]);
  const style = useAnimatedStyle(() => ({ opacity: 1 - t.value, transform: [{ scale: 0.5 + t.value * 0.9 }] }));
  return (
    <>
      <Animated.View style={[styles.ring, { borderColor: color }, style]} />
      <View style={[styles.ringDot, { backgroundColor: color }]} />
    </>
  );
}

/** A reaction: pops up, moves in its own way as it drifts up, and fades. */
function Reaction({ kind, size }: { kind: ReactionKind; size: number }) {
  const t = useSharedValue(0);
  useEffect(() => {
    t.set(withTiming(1, { duration: REACTION_MS - 100, easing: Easing.linear }));
  }, [t]);
  const motion = kind.motion;
  const style = useAnimatedStyle(() => {
    const p = t.value;
    const pop = p < 0.1 ? (p / 0.1) * 1.3 : p < 0.18 ? 1.3 - ((p - 0.1) / 0.08) * 0.3 : 1;
    const beat = motion === 'beat' ? 1 + 0.16 * Math.max(0, Math.sin(p * 32)) : 1;
    const bounce = motion === 'bounce' ? -Math.abs(Math.sin(p * 14)) * size * 0.35 : 0;
    const turn = motion === 'shake' ? Math.sin(p * 50) * 14 : motion === 'spin' ? Math.min(1, p / 0.35) * 360 : 0;
    return {
      opacity: p > 0.85 ? (1 - p) / 0.15 : 1,
      transform: [{ translateY: -p * size * 0.5 + bounce }, { rotate: `${turn}deg` }, { scale: pop * beat }],
    };
  });
  return (
    <Animated.View style={[styles.reaction, { left: -size / 2, top: -size / 2, width: size, height: size }, style]}>
      <ReactionArt kind={kind} size={size} playing />
    </Animated.View>
  );
}

/** A reaction's picture: an emoji, or a sprite sheet's frames (just the first, if it isn't `playing`). */
function ReactionArt({ kind, size, playing = false }: { kind: ReactionKind; size: number; playing?: boolean }) {
  const sheet = kind.sheet;
  const frames = sheet ? (sheet.frames ?? sheet.columns * sheet.rows) : 1;
  const [frame, setFrame] = useState(0);
  const fps = sheet?.fps ?? 12;
  const loop = !!sheet?.loop;
  useEffect(() => {
    if (!playing || frames < 2) return;
    const timer = setInterval(() => setFrame((f) => (loop ? (f + 1) % frames : Math.min(f + 1, frames - 1))), 1000 / fps);
    return () => clearInterval(timer);
  }, [playing, frames, fps, loop]);
  if (!sheet) {
    return (
      <Text allowFontScaling={false} style={{ fontSize: size * 0.8, lineHeight: size, textAlign: 'center' }}>
        {kind.emoji}
      </Text>
    );
  }
  return (
    <View style={{ width: size, height: size, overflow: 'hidden' }}>
      <Image
        source={sheet.image}
        resizeMode="stretch"
        fadeDuration={0}
        style={{ position: 'absolute', left: -(frame % sheet.columns) * size, top: -Math.floor(frame / sheet.columns) * size, width: sheet.columns * size, height: sheet.rows * size }}
      />
    </View>
  );
}

interface Finger {
  onTap: () => void;
  onMove: (x: number, y: number) => void;
  /** Let go of, having been dragged (or, `lost`, taken away). */
  onEnd: (x: number, y: number, lost: boolean) => void;
}

/** How far a finger goes before it's dragging. */
const DRAG_SLOP = 10;

/** Touches on something that can be tapped, or dragged out of. (By the table's own kind of gesture: with a PanResponder, dragging didn't work on an iPad.) */
function useFinger(finger: Finger) {
  const [touch] = useState(() => {
    const box = { finger, down: false, dragging: false, x: 0, y: 0 };
    const down = (x: number, y: number) => {
      Object.assign(box, { down: true, dragging: false, x, y });
    };
    const move = (x: number, y: number) => {
      if (!box.down || (!box.dragging && Math.hypot(x - box.x, y - box.y) < DRAG_SLOP)) return;
      if (!box.dragging) haptics.lift();
      box.dragging = true;
      box.finger.onMove(x, y);
    };
    const end = (x: number, y: number, lost: boolean) => {
      if (!box.down) return;
      box.down = false;
      if (box.dragging) box.finger.onEnd(x, y, lost);
      else if (!lost) box.finger.onTap();
      box.dragging = false;
    };
    return {
      set: (f: Finger) => {
        box.finger = f;
      },
      gesture: Gesture.Manual()
        .hitSlop(4)
        .onTouchesDown((e, manager) => {
          // (Just the first finger.)
          if (e.allTouches.length > e.changedTouches.length) return;
          manager.activate();
          scheduleOnRN(down, e.changedTouches[0].absoluteX, e.changedTouches[0].absoluteY);
        })
        .onTouchesMove((e) => {
          if (e.allTouches.length) scheduleOnRN(move, e.allTouches[0].absoluteX, e.allTouches[0].absoluteY);
        })
        .onTouchesUp((e, manager) => {
          if (e.allTouches.length > e.changedTouches.length) return;
          scheduleOnRN(end, e.changedTouches[0].absoluteX, e.changedTouches[0].absoluteY, false);
          manager.end();
        })
        .onTouchesCancelled(() => {
          scheduleOnRN(end, 0, 0, true);
        }),
    };
  });
  touch.set(finger);
  return touch.gesture;
}

const BUTTON = 44;
const ITEM = 44;
/** The finger's this far under what's pointed at (or the reaction carried), so it can be seen. */
const LIFT = 34;

/**
 * The button by the hand: dragged out over the table, it points there on everyone's screen; tapped, it shows the
 * reactions, each tapped to send it or dragged to where it's to be.
 */
export function LiveButton({ id, right, top, toTable }: { id: string; right: number; top: number; toTable: (x: number, y: number) => { x: number; y: number } }) {
  const [open, setOpen] = useState(false);
  const [carried, setCarried] = useState<{ kind: ReactionKind; x: number; y: number } | null>(null);
  // The last place sent, and when.
  const [sent] = useState(() => {
    const box = { x: 0, y: 0, at: 0, pointing: null as { x: number; y: number } | null };
    const send = (p: { x: number; y: number }) => {
      Object.assign(box, { x: p.x, y: p.y, at: Date.now() });
      sendLive(id, { k: 'point', x: p.x, y: p.y });
    };
    return {
      point: (p: { x: number; y: number }) => {
        box.pointing = p;
        if (Date.now() - box.at >= LIVE_MS) send(p);
      },
      /** As it goes on: the last place it got to, and then that it's still there. */
      keep: () => {
        const p = box.pointing;
        if (p && (p.x !== box.x || p.y !== box.y ? Date.now() - box.at >= LIVE_MS : Date.now() - box.at >= STILL_MS)) send(p);
      },
      end: () => {
        if (!box.pointing) return;
        send(box.pointing);
        box.pointing = null;
        sendLive(id, { k: 'pointed' });
      },
    };
  });
  useEffect(() => {
    const timer = setInterval(sent.keep, LIVE_MS);
    return () => {
      clearInterval(timer);
      sent.end();
    };
  }, [sent]);
  const gesture = useFinger({
    onTap: () => {
      haptics.tick();
      setOpen(!open);
    },
    onMove: (x, y) => {
      if (open) setOpen(false);
      sent.point(toTable(x, y - LIFT));
    },
    onEnd: sent.end,
  });
  return (
    <>
      {/* (A tap anywhere else puts the reactions away.) */}
      {open && !carried ? <Pressable style={StyleSheet.absoluteFill} onPress={() => setOpen(false)} accessibilityLabel="Close" /> : null}
      {open ? (
        <View style={[styles.tray, { right, top: top - BUTTON - 10, opacity: carried ? 0 : 1 }]}>
          {REACTIONS.map((kind) => (
            <ReactionItem
              key={kind.key}
              kind={kind}
              onSend={() => {
                setOpen(false);
                haptics.tick();
                sendLive(id, { k: 'react', r: kind.key });
              }}
              onCarry={(x, y) => setCarried({ kind, x, y: y - LIFT })}
              onPlace={(x, y, lost) => {
                setCarried(null);
                setOpen(false);
                if (lost) return;
                haptics.drop();
                sendLive(id, { k: 'react', r: kind.key, ...toTable(x, y - LIFT) });
              }}
            />
          ))}
        </View>
      ) : null}
      {carried ? (
        <View pointerEvents="none" style={[styles.nowhere, { left: carried.x - 32, top: carried.y - 32 }]}>
          <ReactionArt kind={carried.kind} size={64} />
        </View>
      ) : null}
      <GestureDetector gesture={gesture}>
      <View collapsable={false} style={[styles.button, { right, top }]} accessible accessibilityRole="button" accessibilityLabel="Reactions" accessibilityHint="Drag from it to point at the table." onAccessibilityTap={() => setOpen(!open)}>
        <SymbolView name={open ? { ios: 'xmark', android: 'close', web: 'close' } : { ios: 'hand.point.up.left.fill', android: 'touch_app', web: 'touch_app' }} size={19} tintColor={colors.text} />
      </View>
      </GestureDetector>
    </>
  );
}

function ReactionItem({ kind, onSend, onCarry, onPlace }: { kind: ReactionKind; onSend: () => void; onCarry: (x: number, y: number) => void; onPlace: (x: number, y: number, lost: boolean) => void }) {
  const gesture = useFinger({ onTap: onSend, onMove: onCarry, onEnd: onPlace });
  return (
    <GestureDetector gesture={gesture}>
    <View collapsable={false} style={styles.item} accessible accessibilityRole="button" accessibilityLabel={kind.name} onAccessibilityTap={onSend}>
      <ReactionArt kind={kind} size={34} />
    </View>
    </GestureDetector>
  );
}

const glass = { backgroundColor: 'rgba(8,18,26,0.75)', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.22)' } as const;
const styles = StyleSheet.create({
  nowhere: { position: 'absolute', left: 0, top: 0, width: 0, height: 0, overflow: 'visible' },
  eye: { position: 'absolute', left: -16, top: -16, width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  ring: { position: 'absolute', left: -RING / 2, top: -RING / 2, width: RING, height: RING, borderRadius: RING / 2, borderWidth: 4 },
  ringDot: { position: 'absolute', left: -7, top: -7, width: 14, height: 14, borderRadius: 7, borderWidth: 2, borderColor: '#fff' },
  tagAt: { position: 'absolute', left: -60, top: 24, width: 120, alignItems: 'center' },
  tag: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 9, maxWidth: 120 },
  tagText: { color: '#0c151c', fontSize: 11, fontWeight: '700' },
  reaction: { position: 'absolute', alignItems: 'center', justifyContent: 'center' },
  button: { ...glass, position: 'absolute', width: BUTTON, height: BUTTON, borderRadius: BUTTON / 2, alignItems: 'center', justifyContent: 'center' },
  tray: { ...glass, position: 'absolute', flexDirection: 'row', height: BUTTON, borderRadius: BUTTON / 2, paddingHorizontal: 6 },
  item: { width: ITEM, height: BUTTON, alignItems: 'center', justifyContent: 'center' },
});
