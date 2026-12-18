// The coin, drawn the same on a table and on a kit's coin page: thick, with a milled edge, turning over as it's
// tossed and rocking on its rim as it lands.
import { Circle, Group, Image as SkImage, Path, Skia } from '@shopify/react-native-skia';
import type { Matrix4, SamplingOptions, SkImage as SkiaImage, SkPath, Transforms3d } from '@shopify/react-native-skia';
import { useLayoutEffect, useMemo, useState } from 'react';
import { Easing, makeMutable, useDerivedValue, withDelay, withSequence, withTiming } from 'react-native-reanimated';
import type { SharedValue } from 'react-native-reanimated';

import { prefersReducedMotion } from './CardView';

/** How long a toss takes (it lands as its sound does), and how many times the coin turns over in it. */
export const TOSS_MS = 600;
const TURNS = 3;
/** How long it rocks on its rim after landing, and how far it's tipped as it starts (in radians, near enough). */
const SETTLE_MS = 460;
const ROCK = 0.34;
/** How much of its face shows lying flat: it's seen from a little above, so its edge shows too. */
export const TILT = 0.88;
/**
 * How thick it is, for its radius, and how many discs draw that edge, one under another: all one color, so they read
 * as one solid rim, its milling the same notches on each, which line up into upright ridges.
 */
const THICK = 0.17;
const SLICES = 22;
const RIDGES = 48;
/**
 * The art's smoothing. Not by ready-made smaller copies of it (mipmaps): a face squashed as it turns was drawn from
 * one far too small, and went soft all through a toss.
 */
const SHARP: SamplingOptions = { B: 0, C: 0.5 };

export const COIN_HEADS = require('../../assets/pieces/coin-heads.png');
export const COIN_TAILS = require('../../assets/pieces/coin-tails.png');

/** How far it's turned over with a side up: heads (1) at whole turns, tails (2) at halves. */
const turned = (value: number) => (value === 1 ? 0 : Math.PI);

export interface CoinMotion {
  /** How far it's turned over, how far through a toss it is, and through the rocking after (1: lying still). */
  turn: SharedValue<number>;
  time: SharedValue<number>;
  settle: SharedValue<number>;
  /** How far the toss carries it, from where it set off to where it lands. */
  dx: number;
  dy: number;
  /** Which toss this is, and whether it is one (not just a change of side). */
  key: number;
  tossed: boolean;
}

/** How long a coin's toss and settling take together. */
export const COIN_MS = TOSS_MS + SETTLE_MS;

/**
 * The motion of a coin showing `value`: a new `rollKey` tosses it (once `ready`, say when the table has it where it
 * lands); any other change of side (an undo) just turns it over. Each starts with values of its own, already at the
 * start, so no frame shows it as it'll end.
 */
export function useCoinMotion(value: number, rollKey: number, ready = true, drift?: { dx: number; dy: number }, lead = 0): CoinMotion {
  const make = (key: number, from: number, to: number, tossed: boolean) => ({
    key,
    from,
    value: to,
    tossed,
    dx: tossed ? (drift?.dx ?? 0) : 0,
    dy: tossed ? (drift?.dy ?? 0) : 0,
    turn: makeMutable(turned(tossed ? from : to)),
    time: makeMutable(tossed ? 0 : 1),
    settle: makeMutable(1),
  });
  const [motion, setMotion] = useState(() => make(rollKey, value, value, false));
  if (ready && rollKey !== motion.key) setMotion(make(rollKey, motion.value, value, !!rollKey && !prefersReducedMotion()));
  else if (ready && value !== motion.value) setMotion(make(motion.key, value, value, false));

  useLayoutEffect(() => {
    if (!motion.tossed) return;
    // Whole turns, and half of one more if it lands the other way up.
    const end = turned(motion.from) + TURNS * 2 * Math.PI + (motion.from === motion.value ? 0 : Math.PI);
    motion.turn.set(withDelay(lead, withTiming(end, { duration: TOSS_MS, easing: Easing.out(Easing.quad) })));
    motion.time.set(withDelay(lead, withTiming(1, { duration: TOSS_MS, easing: Easing.linear })));
    // Lying still till it lands, then tipped, and rocking round its rim till it lies flat.
    motion.settle.set(withDelay(lead + TOSS_MS, withSequence(withTiming(0, { duration: 0 }), withTiming(1, { duration: SETTLE_MS, easing: Easing.linear }))));
  }, [motion, lead]);
  return motion;
}

export interface CoinFace {
  art: SkiaImage | null;
  /** The player's own picture: given a gold rim. */
  own?: boolean;
}

/** The coin itself, of radius `r` with the middle of its face at (cx, cy), turned `angle` degrees as it lies. */
export function CoinBody({
  r,
  cx,
  cy,
  motion,
  heads,
  tails,
  angle = 0,
  ring,
}: {
  r: number;
  cx: number;
  cy: number;
  motion: CoinMotion;
  heads: CoinFace;
  tails: CoinFace;
  angle?: number;
  /** Outlined, when it's picked out. */
  ring?: { color: string; width: number | SharedValue<number> };
}) {
  const { turn, settle } = motion;
  // How far it's tipped as it rocks: up quickly from the landing, then dying away.
  const rock = useDerivedValue(() => ROCK * Math.min(1, settle.value * 8) * (1 - settle.value) ** 1.5);
  // Its face's shape: squashed as it turns over and, rocking, the high side of its rim going round it, faster as it
  // lies flatter (as a real coin's does).
  const tip = useDerivedValue(() => {
    const flat = Math.max(0.03, Math.abs(Math.cos(turn.value)) * TILT);
    const round = Math.PI / 2 + 2 * Math.PI * (1.2 * settle.value + 1.8 * settle.value ** 2);
    const lean = rock.value;
    return [1, 0, 0, 0, -lean * Math.cos(round), flat - lean * Math.sin(round), 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] as Matrix4;
  });
  // (Tipped on its rim, its middle stands a little off the table.)
  const face = useDerivedValue<Transforms3d>(() => [{ translateX: cx }, { translateY: cy - rock.value * r * 0.25 }, { matrix: tip.value }]);
  const headsUp = useDerivedValue(() => (Math.cos(turn.value) >= 0 ? 1 : 0));
  const tailsUp = useDerivedValue(() => 1 - headsUp.value);
  const ridges = useMemo(() => {
    const path = Skia.PathBuilder.Make();
    const at = r * 0.97;
    for (let i = 0; i < RIDGES; i++) path.addArc({ x: -at, y: -at, width: at * 2, height: at * 2 }, (i * 360) / RIDGES, 180 / RIDGES);
    return path.build();
  }, [r]);
  return (
    <>
      {Array.from({ length: SLICES }, (_, i) => (
        <Slice key={i} i={SLICES - i} r={r} cx={cx} cy={cy} turn={turn} rock={rock} tip={tip} ridges={ridges} />
      ))}
      <Group transform={face}>
        <Group transform={[{ rotate: (angle * Math.PI) / 180 }]}>
          <Group opacity={headsUp}>
            <Face r={r} face={heads} />
          </Group>
          <Group opacity={tailsUp}>
            <Face r={r} face={tails} />
          </Group>
        </Group>
        {ring ? <Circle cx={0} cy={0} r={r} color={ring.color} style="stroke" strokeWidth={ring.width} /> : null}
      </Group>
    </>
  );
}

/** One slice of the coin's edge, the `i`th below its face. */
function Slice({
  i,
  r,
  cx,
  cy,
  turn,
  rock,
  tip,
  ridges,
}: {
  i: number;
  r: number;
  cx: number;
  cy: number;
  turn: SharedValue<number>;
  rock: SharedValue<number>;
  tip: SharedValue<Matrix4>;
  ridges: SkPath;
}) {
  // More of the edge shows the more it's turned on its side.
  const place = useDerivedValue<Transforms3d>(() => {
    const down = ((r * THICK * (0.55 + 0.45 * Math.abs(Math.sin(turn.value)))) / SLICES) * i;
    return [{ translateX: cx }, { translateY: cy - rock.value * r * 0.25 + down }, { matrix: tip.value }];
  });
  return (
    <Group transform={place}>
      {/* (The lowest a shade darker: the line of its far side.) */}
      <Circle cx={0} cy={0} r={r} color={i === SLICES ? '#6b4c0e' : '#c29429'} />
      {i === SLICES ? null : <Path path={ridges} color="#94691a" style="stroke" strokeWidth={r * 0.06} />}
    </Group>
  );
}

/** A side of the coin, about (0, 0): its art, cut just inside its rim so no pale fringe shows round it. */
function Face({ r, face: { art, own } }: { r: number; face: CoinFace }) {
  const round = useMemo(() => Skia.PathBuilder.Make().addCircle(0, 0, r).build(), [r]);
  // (The art's own dark outline is cut off with it, and drawn again cleanly: cut through, it showed as dots.)
  const out = own ? r : r * 1.045;
  return (
    <>
      {/* Gold under it, for the moment before the art has loaded. */}
      <Circle cx={0} cy={0} r={r * 0.99} color="#d9a92f" />
      {art ? (
        <Group clip={round}>
          <SkImage image={art} x={-out} y={-out} width={out * 2} height={out * 2} fit="cover" sampling={SHARP} />
        </Group>
      ) : null}
      {own ? <Circle cx={0} cy={0} r={r * 0.95} color="#c9a133" style="stroke" strokeWidth={r * 0.1} /> : null}
      <Circle cx={0} cy={0} r={r * 0.99} color="#7a560f" style="stroke" strokeWidth={r * 0.022} />
    </>
  );
}
