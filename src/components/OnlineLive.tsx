// What players see of one another as it happens on an online table (see lib/online/live): things being dragged, where
// they're pointing, their reactions, and what they're peeking at; and the button to point and react with.
import { SymbolView } from 'expo-symbols';
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import type { SharedValue } from 'react-native-reanimated';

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

/** Where the button is on the table's view, and the reactions over it (if they're out): touches there are theirs. Read on the UI thread. */
export interface LivePad {
  left: number;
  top: number;
  right: number;
  bottom: number;
  open: boolean;
  trayLeft: number;
  trayTop: number;
}

/** Whether a touch is on the button or the reactions. */
export function onLivePad(pad: LivePad, x: number, y: number) {
  'worklet';
  if (x >= pad.left - 8 && x <= pad.right + 8 && y >= pad.top - 8 && y <= pad.bottom + 8) return true;
  return pad.open && x >= pad.trayLeft - 4 && x <= pad.right + 4 && y >= pad.trayTop - 8 && y <= pad.top;
}

/**
 * Touches on the button and the reactions, passed on by the table's own gesture (which has every touch on the table,
 * and follows a finger wherever it goes): tapped, or dragged out of.
 */
export function makeLiveTouch() {
  const box = { at: null as ((x: number, y: number) => Finger | null) | null, close: () => {}, finger: null as Finger | null, dragging: false, x: 0, y: 0 };
  return {
    /** What's where (null: nothing, as the button isn't there), and how the reactions are put away. */
    set: (at: ((x: number, y: number) => Finger | null) | null, close: () => void) => {
      box.at = at;
      box.close = close;
    },
    close: () => box.close(),
    down: (x: number, y: number) => {
      Object.assign(box, { finger: box.at?.(x, y) ?? null, dragging: false, x, y });
    },
    move: (x: number, y: number) => {
      if (!box.finger || (!box.dragging && Math.hypot(x - box.x, y - box.y) < DRAG_SLOP)) return;
      if (!box.dragging) haptics.lift();
      box.dragging = true;
      box.finger.onMove(x, y);
    },
    end: (x: number, y: number, lost: boolean) => {
      const finger = box.finger;
      if (!finger) return;
      box.finger = null;
      if (box.dragging) finger.onEnd(x, y, lost);
      else if (!lost) finger.onTap();
      box.dragging = false;
    },
  };
}
export type LiveTouch = ReturnType<typeof makeLiveTouch>;

const BUTTON = 44;
const ITEM = 44;
const TRAY_PAD = 6;
const TRAY_W = REACTIONS.length * ITEM + TRAY_PAD * 2;
/** The finger's this far under what's pointed at (or the reaction carried), so it can be seen. */
const LIFT = 34;

/**
 * The button by the hand: dragged out over the table, it points there on everyone's screen; tapped, it shows the
 * reactions, each tapped to send it or dragged to where it's to be.
 */
export function LiveButton({
  id,
  right,
  top,
  pad,
  touch,
  toTable,
}: {
  id: string;
  /** Its right edge, across the table's view. */
  right: number;
  top: number;
  pad: SharedValue<LivePad | null>;
  touch: LiveTouch;
  toTable: (x: number, y: number) => { x: number; y: number };
}) {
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
  const button: Finger = {
    onTap: () => {
      haptics.tick();
      setOpen(!open);
    },
    onMove: (x, y) => {
      setOpen(false);
      sent.point(toTable(x, y - LIFT));
    },
    onEnd: sent.end,
  };
  const send = (kind: ReactionKind) => {
    setOpen(false);
    haptics.tick();
    sendLive(id, { k: 'react', r: kind.key });
  };
  const reaction = (kind: ReactionKind): Finger => ({
    onTap: () => send(kind),
    onMove: (x, y) => setCarried({ kind, x, y: y - LIFT }),
    onEnd: (x, y, lost) => {
      setCarried(null);
      setOpen(false);
      if (lost) return;
      haptics.drop();
      sendLive(id, { k: 'react', r: kind.key, ...toTable(x, y - LIFT) });
    },
  });
  const trayLeft = right - TRAY_W;
  const trayTop = top - BUTTON - 10;
  useEffect(() => {
    pad.set({ left: right - BUTTON, top, right, bottom: top + BUTTON, open, trayLeft, trayTop });
  }, [pad, right, top, open, trayLeft, trayTop]);
  useEffect(() => {
    touch.set(
      (x, y) => {
        // (Between the two, the nearer.)
        if (!open || y > top - 5) return button;
        const i = Math.floor((x - trayLeft - TRAY_PAD) / ITEM);
        return reaction(REACTIONS[Math.max(0, Math.min(REACTIONS.length - 1, i))]);
      },
      () => setOpen(false),
    );
  });
  useEffect(
    () => () => {
      pad.set(null);
      touch.set(null, () => {});
    },
    [pad, touch],
  );
  // (Only drawn: their touches go through to the table, whose gesture passes them on.)
  return (
    <>
      {open ? (
        <View pointerEvents="none" style={[styles.tray, { left: trayLeft, top: trayTop, opacity: carried ? 0 : 1 }]}>
          {REACTIONS.map((kind) => (
            <View key={kind.key} style={styles.item} accessible accessibilityRole="button" accessibilityLabel={kind.name} onAccessibilityTap={() => send(kind)}>
              <ReactionArt kind={kind} size={34} />
            </View>
          ))}
        </View>
      ) : null}
      {carried ? (
        <View pointerEvents="none" style={[styles.carried, { left: carried.x - 32, top: carried.y - 32 }]}>
          <ReactionArt kind={carried.kind} size={64} />
        </View>
      ) : null}
      <View
        pointerEvents="none"
        style={[styles.button, { left: right - BUTTON, top }]}
        accessible
        accessibilityRole="button"
        accessibilityLabel="Reactions"
        accessibilityHint="Drag from it to point at the table."
        onAccessibilityTap={() => setOpen(!open)}>
        <SymbolView name={open ? { ios: 'xmark', android: 'close', web: 'close' } : { ios: 'hand.point.up.left.fill', android: 'touch_app', web: 'touch_app' }} size={19} tintColor={colors.text} />
      </View>
    </>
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
  tray: { ...glass, position: 'absolute', flexDirection: 'row', justifyContent: 'center', width: TRAY_W, height: BUTTON, borderRadius: BUTTON / 2 },
  carried: { position: 'absolute', width: 64, height: 64, alignItems: 'center', justifyContent: 'center' },
  item: { width: ITEM, height: BUTTON, alignItems: 'center', justifyContent: 'center' },
});
