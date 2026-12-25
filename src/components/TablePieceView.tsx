import { BlendColor, BlurMask, Canvas, Circle, ColorMatrix, FilterMode, Group, Image as SkImage, matchFont, MipmapMode, Morphology, Oval, Path, PathOp, Shadow, Skia, Text as SkText, useImage, vec } from '@shopify/react-native-skia';
import type { SamplingOptions, SkFont, SkImage as SkiaImage, SkPath } from '@shopify/react-native-skia';
import Reanimated, { Easing as ReEasing, interpolate, makeMutable, useAnimatedStyle, useDerivedValue, useFrameCallback, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';
import { scheduleOnUI } from 'react-native-worklets';
import type { SharedValue } from 'react-native-reanimated';
import { drawCubeSlots, restingTurn, SIDE_VALUES, tumbleFor, tumblingTurn } from '../lib/cube3d';
import type { Mat, SideSlot, Tumble } from '../lib/cube3d';
import { drawPoly, polyModel, restingPolyTurn } from '../lib/polyhedra';
import type { FaceLabel, PolyModel, PolySlot } from '../lib/polyhedra';
import { createContext, memo, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ReactElement, ReactNode } from 'react';
import { Animated, Easing, Platform, StyleSheet, Text, View } from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';

import { Image } from 'expo-image';

import * as haptics from '../lib/haptics';
import { playSound } from '../lib/sounds';
import {
  bagItems,
  defaultPieceColor,
  faceCount,
  handfulOf,
  LABEL_SIZE,
  labelAlignOf,
  pieceSizeOf,
  rollDie,
  SCORE_COLUMN,
  SCORE_HEAD,
  SCORE_ADD,
  SCORE_PAD,
  SCORE_ROW,
  SCORE_TOTAL,
  scoreWindow,
  scoreColumns,
  scoreNames,
  scoreText,
  STANDEE_FEET,
  standeeFrame,
  TEXT_LINE,
  TEXT_SIZE,
  textLines,
  textPad,
  timerText,
} from '../lib/sandbox';
import { imageUri, isSeeThrough } from '../lib/storage';
import type { StandeeFigure, TablePiece } from '../lib/sandbox';
import { thicknessOf, tokenOutline, tokenShapeOf } from '../lib/tokenShapes';
import type { TokenShape } from '../lib/tokenShapes';
import { colors } from '../theme';
import { prefersReducedMotion } from './CardView';
import { SelectionRing, useRingWidth } from './selectionRing';
import { COIN_HEADS, COIN_MS, COIN_TAILS, CoinBody, useCoinMotion } from './coin';
import type { CoinFace, CoinMotion } from './coin';

/** How long a die tumbles when rolled; and how often its face changes as it starts, slowing as it settles. */
export const ROLL_MS = 820;
const ROLL_FACE_MS = 45;
const ROLL_FACE_SLOWING = 1.22;
/** How many whole turns a rolled die spins as it goes. */
const ROLL_TURNS = 2;
/** How much bigger a piece looks while it's dragged. */
const LIFT = 1.08;
/**
 * A piece's drawing is made up to this many times bigger than it lies and shrunk back down, so it stays sharp when
 * the table's zoomed in on it (the camera scales the table's drawing up); but never bigger than MAX_CANVAS across
 * (a big scaled-up piece drawn that much bigger was more than the phone could draw, and went missing or awry).
 */
const OVERSAMPLE = 3;
const MAX_CANVAS = 1100;
/** How much bigger the piece being drawn is drawn (see OVERSAMPLE), for its parts' drawings. */
const OversampleContext = createContext(OVERSAMPLE);
/** Room round a die's drawing, as a share of its size, for its shadow. */
const PAD = 0.2;
/**
 * The same for a die in 3D, which is drawn bigger as it bounces: room for a d6 on its corner at the top of its first
 * bounce. (It's redrawn at each size rather than its finished drawing stretched, as a tossed coin is: rolling dice
 * looked blocky while their view was scaled.) And the most its drawing's across, less than MAX_CANVAS for there can
 * be a lot of dice.
 */
const SOLID_PAD = 0.55;
const SOLID_MAX_CANVAS = 900;
/** A rolled die's bounces: how far through the roll, and how much bigger it looks (nearer) then. */
const BOUNCE_AT = [0, 0.16, 0.34, 0.5, 0.64, 0.78, 1];
const BOUNCE_SCALE = [1, 1.32, 1, 1.14, 1, 1.04, 1];

/** Where a d6's pips go, on a 3 × 3 grid (0 top-left to 8 bottom-right), for each face. */
const PIPS: Record<number, number[]> = {
  1: [4],
  2: [0, 8],
  3: [0, 4, 8],
  4: [0, 2, 6, 8],
  5: [0, 2, 4, 6, 8],
  6: [0, 2, 3, 5, 6, 8],
};

type Pt = [number, number];

// A d6's cube (in a 0–1 box): its top face, and how far back its sides go (down and to the right).
const CUBE_FACE = { x: 0.02, y: 0.02, size: 0.8 };
const CUBE_DEPTH = 0.14;
const CUBE_ROUND = 0.1;
const [FL, FT, FR, FB] = [CUBE_FACE.x, CUBE_FACE.y, CUBE_FACE.x + CUBE_FACE.size, CUBE_FACE.y + CUBE_FACE.size];
const CUBE_TOP: Pt[] = [
  [FL, FT],
  [FR, FT],
  [FR, FB],
  [FL, FB],
];
/** The whole cube's outline: the top face's top and left edges, then round the far side. */
const CUBE_OUTLINE: Pt[] = [
  [FL, FT],
  [FR, FT],
  [FR + CUBE_DEPTH, FT + CUBE_DEPTH],
  [FR + CUBE_DEPTH, FB + CUBE_DEPTH],
  [FL + CUBE_DEPTH, FB + CUBE_DEPTH],
  [FL, FB],
];
/** Its bottom side (the right side is the rest of the outline round the top face). */
const CUBE_BOTTOM: Pt[] = [
  [FL, FB],
  [FR, FB],
  [FR + CUBE_DEPTH, FB + CUBE_DEPTH],
  [FL + CUBE_DEPTH, FB + CUBE_DEPTH],
];

/** Points turned `deg` degrees clockwise round a middle (all in the 0–1 box). */
function turned(pts: Pt[], deg: number, mid: Pt = [0.5, 0.5]): Pt[] {
  if (!deg) return pts;
  const r = (deg * Math.PI) / 180;
  const [c, s] = [Math.cos(r), Math.sin(r)];
  return pts.map(([x, y]) => [mid[0] + (x - mid[0]) * c - (y - mid[1]) * s, mid[1] + (x - mid[0]) * s + (y - mid[1]) * c]);
}

/** The smallest shape round some points that bulges nowhere inward, clockwise on screen. */
function hullOf(pts: Pt[]): Pt[] {
  const sorted = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: Pt, a: Pt, b: Pt) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list: Pt[]) => {
    const out: Pt[] = [];
    for (const p of list) {
      while (out.length >= 2 && cross(out[out.length - 2], out[out.length - 1], p) <= 0) out.pop();
      out.push(p);
    }
    out.pop();
    return out;
  };
  return [...half(sorted), ...half([...sorted].reverse())].reverse();
}

/**
 * Whether dice are drawn in 3D, tumbling over their real faces when rolled (see lib/cube3d, lib/polyhedra), or flat:
 * on a table, 3D; anywhere else (menus' previews), flat.
 */
export const Dice3DContext = createContext(false);

/** A d6's face as its own square (0–1 across and down), its corners rounded as the cube's are (made once). */
let faceSquare: SkPath | null = null;
function FACE_SQUARE_PATH() {
  if (!faceSquare) {
    const r = CUBE_ROUND / CUBE_FACE.size;
    faceSquare = Skia.PathBuilder.Make().addRRect(Skia.RRectXY(Skia.XYWHRect(0, 0, 1, 1), r, r)).build();
  }
  return faceSquare;
}

/** The middle of a d6's top face, which it turns about. */
const CUBE_MID: Pt = [FL + CUBE_FACE.size / 2, FT + CUBE_FACE.size / 2];

/**
 * A d6 lying turned `deg` degrees, still seen from a little above and to the left: its top face turned, and the
 * sides that face down and right (where it's seen from) slanting back from it, each shaded by which way it faces;
 * and its whole outline round both. Unturned, it's the cube as it always was (see CUBE_OUTLINE).
 */
function cubeAt(deg: number) {
  const top = turned(CUBE_TOP, deg, CUBE_MID);
  const back = top.map(([x, y]) => [x + CUBE_DEPTH, y + CUBE_DEPTH] as Pt);
  const sides = top.flatMap((a, i) => {
    const b = top[(i + 1) % top.length];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const [nx, ny] = [(b[1] - a[1]) / len, -(b[0] - a[0]) / len];
    // Only those turned toward where it's seen from (down and to the right) show.
    if (nx + ny <= 0) return [];
    // A right side's as dark as it was, a bottom one darker, and those between, between.
    return [{ pts: [a, b, back[(i + 1) % top.length], back[i]] as Pt[], light: -0.39 + 0.09 * nx - 0.09 * ny }];
  });
  return { top, outline: hullOf([...top, ...back]), sides };
}

/** A color made lighter (toward 1) or darker (toward −1), for a face catching more or less of the light. */
function shade(hex: string, k: number): string {
  // (A worklet too: a 3D die's sides are shaded on the animation thread as it tumbles.)
  'worklet';
  const n = parseInt(hex.slice(1), 16);
  const to = k > 0 ? 255 : 0;
  const t = Math.min(1, Math.abs(k));
  const mix = (c: number) => Math.round(c + (to - c) * t);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(mix);
  return `rgb(${r}, ${g}, ${b})`;
}

/** Whether a color is light (dark marks go on it) or dark (light ones do). */
function isLight(hex: string): boolean {
  const n = parseInt(hex.slice(1), 16);
  return 0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255) > 160;
}

/** Points round a middle, starting straight up (−90°), at a given reach (all in a 0–1 box). */
const ring = (count: number, reach: number, mid: Pt = [0.5, 0.5], start = -90): Pt[] =>
  Array.from({ length: count }, (_, i) => {
    const a = ((start + (360 / count) * i) * Math.PI) / 180;
    return [mid[0] + reach * Math.cos(a), mid[1] + reach * Math.sin(a)];
  });

/**
 * How lit a face is, from where it lies: the light comes from the top left, so faces turned that way are lighter
 * and those turned away darker. The face looking straight up (in the middle) is lit evenly.
 */
function lightOf(face: Pt[]): number {
  const cx = face.reduce((s, p) => s + p[0], 0) / face.length - 0.5;
  const cy = face.reduce((s, p) => s + p[1], 0) / face.length - 0.5;
  const d = Math.hypot(cx, cy);
  if (d < 0.06) return 0.12;
  return (-(cx * 0.6 + cy * 0.8) / d) * 0.32 - 0.12;
}

/**
 * A die's outline, its faces (each with how lit it is), where its number goes and how big (in a 0–1 box), and the
 * face that shows the player's own art (the one facing up, or for those with a point up, the nearest).
 */
interface DieShape {
  outline: Pt[];
  faces: { pts: Pt[]; light: number }[];
  number: { at: Pt; size: number };
  front: Pt[];
}

const faces = (list: Pt[][], front?: Pt[]) => [
  ...list.map((pts) => ({ pts, light: lightOf(pts) })),
  ...(front ? [{ pts: front, light: 0.12 }] : []),
];

/** Each die's shape, seen from a little above: its faces drawn flat, shaded as if solid. */
function dieShape(sides: number): DieShape {
  if (sides === 4) {
    // A tetrahedron, point up: three faces meet in the middle.
    const [a, b, c]: Pt[] = [
      [0.5, 0.03],
      [0.98, 0.9],
      [0.02, 0.9],
    ];
    const o: Pt = [0.5, 0.6];
    return { outline: [a, b, c], faces: faces([[o, a, b], [o, b, c], [o, c, a]]), number: { at: [0.5, 0.6], size: 0.26 }, front: [o, b, c] };
  }
  if (sides === 8) {
    // An octahedron, point up: four faces round the near point, a little up and left of the middle.
    const [t, r, b, l]: Pt[] = [
      [0.5, 0.0],
      [0.94, 0.5],
      [0.5, 1.0],
      [0.06, 0.5],
    ];
    const o: Pt = [0.46, 0.46];
    return { outline: [t, r, b, l], faces: faces([[t, r, o], [r, b, o], [b, l, o], [l, t, o]]), number: { at: o, size: 0.3 }, front: [r, b, o] };
  }
  if (sides === 10) {
    // A pentagonal trapezohedron: a kite with its front face (the kite-shaped one) facing up.
    const [t, r, b, l]: Pt[] = [
      [0.5, 0.02],
      [0.96, 0.56],
      [0.5, 0.98],
      [0.04, 0.56],
    ];
    const [fr, fb, fl]: Pt[] = [
      [0.76, 0.5],
      [0.5, 0.7],
      [0.24, 0.5],
    ];
    return {
      outline: [t, r, b, l],
      faces: faces(
        [
          [t, r, fr],
          [t, fl, l],
          [l, fl, fb, b],
          [fr, r, b, fb],
        ],
        [t, fr, fb, fl],
      ),
      number: { at: [0.5, 0.44], size: 0.28 },
      front: [t, fr, fb, fl],
    };
  }
  if (sides === 12) {
    // A dodecahedron: a pentagon facing up, five more round it, its outline ten-sided.
    const inner = ring(5, 0.25, [0.5, 0.52]);
    const outer = ring(10, 0.5);
    const round = inner.map((p, i) => [p, outer[2 * i], outer[2 * i + 1], outer[(2 * i + 2) % 10], inner[(i + 1) % 5]]);
    return { outline: outer, faces: faces(round, inner), number: { at: [0.5, 0.52], size: 0.28 }, front: inner };
  }
  if (sides === 100) {
    // A ball of many faces (as a hundred-sided die is): a ring of them round the one facing up, its outline round.
    const outer = ring(20, 0.5);
    const inner = ring(10, 0.27, [0.5, 0.52]);
    const round = inner.map((p, i) => [p, outer[2 * i], outer[2 * i + 1], outer[(2 * i + 2) % 20], inner[(i + 1) % 10]]);
    return { outline: outer, faces: faces(round, inner), number: { at: [0.5, 0.53], size: 0.2 }, front: inner };
  }
  if (sides === 20) {
    // An icosahedron: a triangle facing up in a six-sided outline, the faces round it filling the rest.
    const hex = ring(6, 0.5);
    const tri = ring(3, 0.3);
    const [t0, t1, t2] = tri;
    const round: Pt[][] = [
      [t0, hex[1], t1],
      [t1, hex[3], t2],
      [t2, hex[5], t0],
      [hex[0], hex[1], t0],
      [hex[1], hex[2], t1],
      [hex[2], hex[3], t1],
      [hex[3], hex[4], t2],
      [hex[4], hex[5], t2],
      [hex[5], hex[0], t0],
    ];
    return { outline: hex, faces: faces(round, tri), number: { at: [0.5, 0.53], size: 0.22 }, front: tri };
  }
  return { outline: [], faces: [], number: { at: [0.5, 0.5], size: 0.3 }, front: [] };
}

/** A shape's bounding box (in the 0–1 box). */
function boundsOf(pts: Pt[]) {
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

/**
 * The shape a die's face (or a coin's side) shows the player's art in, for cropping it: its width over its height,
 * and its outline fitted to that box (0–1 across and down), or none for a square with rounded corners (a d6's).
 */
export function faceShape(p: Pick<TablePiece, 'kind' | 'sides'>): { ratio: number; outline: Pt[] | null } {
  if (p.kind === 'coin') return { ratio: 1, outline: ring(48, 0.5) };
  const sides = p.sides ?? 6;
  if (sides === 6) return { ratio: 1, outline: null };
  const { front } = dieShape(sides);
  const box = boundsOf(front);
  return { ratio: box.w / box.h, outline: front.map(([x, y]) => [(x - box.x) / box.w, (y - box.y) / box.h] as Pt) };
}

/**
 * A counter or a die lying on the table, drawn in table units (the camera zooms and turns it with the cards).
 * `at` puts it somewhere else for now (while it's dragged); a new `rollKey` tumbles a die onto its value.
 */
export const TablePieceView = memo(function TablePieceView({
  piece,
  at,
  rollKey = 0,
  rollFrom,
  lifted = false,
  selected = false,
  turn,
  layer,
  flash,
  oversample = OVERSAMPLE,
  standeeBase = false,
  trail,
}: {
  piece: TablePiece;
  /** One of a handful carried (how far back in it, from 0): it trails after the finger (see MovingBox). */
  trail?: number;
  /** A token drawn as a standee's base only, in 3D as its table draws it, with no figure (see StandeeModal). */
  standeeBase?: boolean;
  /** How many times bigger than it lies it's drawn, at most (see OVERSAMPLE): less where nothing's zoomed in on. */
  oversample?: number;
  /** Where it lies among the pieces drawn with it (higher over lower), its view kept in its place among theirs. */
  layer?: number;
  at?: { x: number; y: number };
  /** A turn to draw it at for now (while it's being twisted), instead of its own. */
  turn?: number;
  rollKey?: number;
  /** Where a rolled die set off from, relative to where it now lies (it tumbles across from there). */
  rollFrom?: { dx: number; dy: number; to?: { x: number; y: number } };
  lifted?: boolean;
  /** Picked out with the lasso: outlined in gold. */
  selected?: boolean;
  /** A score pad's + just tapped. */
  flash?: AddPress;
}) {
  // Laid out at its scaled size, and drawn at that size (its parts and lettering sized to match): drawn at its own
  // size and scaled afterward instead, it went soft, scaled up or down.
  const laidOut = piece.scale ?? 1;
  const own = pieceSizeOf({ ...piece, scale: 1 });
  const w = own.w * laidOut;
  const h = own.h * laidOut;
  const x = at?.x ?? piece.x;
  const y = at?.y ?? piece.y;
  const color = piece.color ?? defaultPieceColor(piece);
  // Drawn bigger to stay sharp zoomed in, within what the phone can draw (see OVERSAMPLE).
  const inSolid = useContext(Dice3DContext) && piece.kind === 'die' && isSolid(piece.sides ?? 6);
  const os = Math.max(1, Math.min(oversample, inSolid ? SOLID_MAX_CANVAS / (w * (1 + SOLID_PAD * 2)) : MAX_CANVAS / (Math.max(w, h) * (1 + PAD * 2))));
  // (A die turns its shape itself, still lit and seen from the top left, and a coin its face: see Die, Coin.)
  const spin = `${piece.kind === 'die' || piece.kind === 'coin' ? 0 : (turn ?? piece.angle ?? 0)}deg`;
  const grow = ((piece.scale ?? 1) / laidOut) * (lifted ? LIFT : 1);
  const box = [styles.piece, { left: x - w / 2, top: y - h / 2, width: w, height: h, transform: [{ rotate: spin }, { scale: grow }] }, layer !== undefined && { zIndex: layer }];
  // (A MovingBox places itself, from the corner: see there.)
  const cornered = [styles.piece, { left: 0, top: 0, width: w, height: h }, layer !== undefined && { zIndex: layer }];
  // A standee stands up: the one nearer the bottom of the screen in front, however the table's turned (see StandeeBox).
  const standee = piece.kind === 'token' && !!piece.standing && !!piece.image && layer !== undefined;
  // What can be scooped up in a handful (see handfulOf) is boxed to trail after the finger as it's carried; the
  // rest just lies where it's put. (Always the same box for the same kind, so it's never drawn afresh.)
  const Box = handfulOf(piece) ? MovingBox : standee ? StandeeBox : PlainBox;
  return (
    <OversampleContext.Provider value={os}>
    <Box style={handfulOf(piece) ? cornered : box} x={x} y={y} w={w} h={h} lag={trail} standee={standee} spin={spin} grow={grow}>
      {piece.kind === 'counter' ? (
        <Counter piece={piece} color={color} selected={selected} k={laidOut} />
      ) : piece.kind === 'die' ? (
        <Die piece={piece} color={color} rollKey={rollKey} rollFrom={rollFrom} size={w} selected={selected} angle={turn ?? piece.angle ?? 0} />
      ) : piece.kind === 'coin' ? (
        <Coin piece={piece} rollKey={rollKey} rollFrom={rollFrom} size={w} selected={selected} angle={turn ?? piece.angle ?? 0} />
      ) : piece.kind === 'text' ? (
        <TextLabel piece={piece} color={color} selected={selected} k={laidOut} />
      ) : piece.kind === 'marker' ? (
        <Marker piece={piece} color={color} size={w} selected={selected} />
      ) : piece.kind === 'spinner' ? (
        <Spinner piece={piece} color={color} rollKey={rollKey} size={w} selected={selected} />
      ) : piece.kind === 'token' ? (
        <Token piece={piece} color={color} size={w} selected={selected} k={laidOut} baseOnly={standeeBase} />
      ) : piece.kind === 'timer' ? (
        <Timer piece={piece} color={color} size={w} selected={selected} k={laidOut} />
      ) : piece.kind === 'zone' || piece.kind === 'spot' ? (
        <Zone piece={piece} color={color} k={laidOut} />
      ) : piece.kind === 'score' ? (
        <ScorePad piece={piece} color={color} selected={selected} k={laidOut} flash={flash} />
      ) : piece.kind === 'bag' ? (
        <Bag piece={piece} color={color} w={w} h={h} selected={selected} k={laidOut} />
      ) : piece.kind === 'track' ? (
        <Track piece={piece} color={color} selected={selected} k={laidOut} />
      ) : piece.kind === 'art' ? (
        <Art piece={piece} w={w} h={h} selected={selected} k={laidOut} />
      ) : (
        <PlayingPiece piece={piece} color={color} w={w} h={h} selected={selected} />
      )}
    </Box>
    </OversampleContext.Provider>
  );
});

type BoxProps = {
  style: StyleProp<ViewStyle>;
  x: number;
  y: number;
  children: ReactNode;
  /** MovingBox's own (see there): its size, and the rest. */
  w?: number;
  h?: number;
  lag?: number;
  standee?: boolean;
  spin?: string;
  grow?: number;
};

/**
 * How a handful trails the finger (see MovingBox): the second one's pace (ms to close most of the gap), each further
 * back this much slower, never slower than the most; and how they glide into the grid once set down.
 */
const HANDFUL_TRAIL_MS = 22;
const HANDFUL_TRAIL_STEP_MS = 7;
const HANDFUL_TRAIL_MOST_MS = 65;
const HANDFUL_SETTLE_MS = 70;

/**
 * A box for what can be carried in a handful: where it's moved to, it catches up smoothly (rather than jumping there)
 * while it's one of a handful (`lag`: how far back in the handful, from 0, under the finger), so a handful trails
 * after the finger; and once more as it's set down. A standee's layered as in StandeeBox.
 */
function MovingBox({ style, x, y, w = 0, h = 0, lag, standee, spin = '0deg', grow = 1, children }: BoxProps) {
  const camera = useContext(CameraTurnContext);
  const fallback = useSharedValue(1);
  const zero = useSharedValue(0);
  const a = camera?.a ?? fallback;
  const b = camera?.b ?? zero;
  // Where it's shown (its middle), and where it's headed: only this places it (its box sits at the corner), so it's
  // never put somewhere by one thread and pulled back by the other. Headed somewhere, it closes a share of the gap
  // each frame (never overshooting), at its pace (ms to close most of it); with no pace, it's just there.
  const px = useSharedValue(x);
  const py = useSharedValue(y);
  const gx = useSharedValue(x);
  const gy = useSharedValue(y);
  const pace = useSharedValue(0);
  const frame = useFrameCallback((info) => {
    const p = pace.get();
    const k = p > 0 ? Math.exp(-(info.timeSincePreviousFrame ?? 16) / p) : 0;
    const step = (now: number, to: number) => (Math.abs((now - to) * k) < 0.05 ? to : to + (now - to) * k);
    const nx = step(px.get(), gx.get());
    const ny = step(py.get(), gy.get());
    if (nx !== px.get()) px.set(nx);
    if (ny !== py.get()) py.set(ny);
  }, false);
  const was = useRef(lag);
  const stop = useRef<ReturnType<typeof setTimeout> | null>(null);
  useLayoutEffect(() => {
    const before = was.current;
    was.current = lag;
    // One of a handful, or one just set down from one: headed there at its pace. Otherwise just there.
    const back = lag ?? before;
    // The one under the finger keeps right up with it; each further back trails a little more; set down, they all
    // glide into the grid alike.
    const ms = back === undefined ? 0 : lag === undefined ? HANDFUL_SETTLE_MS : lag === 0 ? 0 : Math.min(HANDFUL_TRAIL_MOST_MS, HANDFUL_TRAIL_MS + lag * HANDFUL_TRAIL_STEP_MS);
    scheduleOnUI(
      (tx: number, ty: number, p: number) => {
        'worklet';
        gx.set(tx);
        gy.set(ty);
        pace.set(p);
        if (!p) {
          px.set(tx);
          py.set(ty);
        }
      },
      x,
      y,
      ms,
    );
    if (back === undefined) return;
    if (stop.current) clearTimeout(stop.current);
    stop.current = null;
    frame.setActive(true);
    // (Settled once it's set down: nothing left to do each frame.)
    if (lag === undefined) stop.current = setTimeout(() => frame.setActive(false), HANDFUL_SETTLE_MS * 8);
  }, [x, y, lag, gx, gy, px, py, pace, frame]);
  useEffect(
    () => () => {
      if (stop.current) clearTimeout(stop.current);
    },
    [],
  );
  const moved = useAnimatedStyle(() => {
    const turn = Math.atan2(b.value, a.value);
    return {
      transform: [{ translateX: px.value - w / 2 }, { translateY: py.value - h / 2 }, { rotate: spin }, { scale: grow }],
      // (A handful carried, over everything else, the one under the finger on top and each further back under it.)
      ...(lag !== undefined
        ? { zIndex: STANDEE_LAYER * 3 - lag }
        : standee
          ? { zIndex: STANDEE_LAYER + Math.round(px.value * Math.sin(turn) + py.value * Math.cos(turn)) }
          : {}),
    };
  });
  return (
    <Reanimated.View pointerEvents="none" style={[style, moved]}>
      {children}
    </Reanimated.View>
  );
}
/** A piece's own box, where it lies. */
function PlainBox({ style, children }: BoxProps) {
  return (
    <View pointerEvents="none" style={style}>
      {children}
    </View>
  );
}
/** Standees are layered over the other pieces, by how far down the screen each stands (above STANDEE_LAYER). */
const STANDEE_LAYER = 100000;
/**
 * A standee's box: layered by how far down the screen it is as the camera turns (one further down stands in front),
 * over the other pieces.
 */
function StandeeBox({ style, x, y, children }: BoxProps) {
  const camera = useContext(CameraTurnContext);
  const fallback = useSharedValue(1);
  const zero = useSharedValue(0);
  const a = camera?.a ?? fallback;
  const b = camera?.b ?? zero;
  const layer = useAnimatedStyle(() => {
    const turn = Math.atan2(b.value, a.value);
    return { zIndex: STANDEE_LAYER + Math.round(x * Math.sin(turn) + y * Math.cos(turn)) };
  });
  return (
    <Reanimated.View pointerEvents="none" style={[style, layer]}>
      {children}
    </Reanimated.View>
  );
}

/** Sizes a piece's parts (its buttons, lettering, edges) at its scale `k`, so it's drawn at the size it's shown. */
const scaled = (k: number) => (n: number) => n * k;

function Counter({ piece, color, selected, k }: { piece: TablePiece; color: string; selected: boolean; k: number }) {
  const ink = isLight(color) ? '#2c2c2a' : '#ffffff';
  const z = scaled(k);
  const button = { width: z(40), height: z(40), borderRadius: z(20) };
  return (
    <View
      style={[
        styles.counter,
        { backgroundColor: color, borderColor: shade(color, isLight(color) ? -0.25 : 0.3), paddingHorizontal: z(8), borderRadius: z(30), borderWidth: z(1) },
      ]}>
      {/* Picked out with the lasso: outlined in gold. */}
      {selected ? <SelectionRing radius={z(30)} /> : null}
      <View style={[styles.counterButton, button, { backgroundColor: shade(color, isLight(color) ? -0.12 : 0.16) }]}>
        <Text allowFontScaling={false} style={[styles.counterSign, { color: ink, fontSize: z(26), marginTop: z(-2) }]}>
          −
        </Text>
      </View>
      <Text allowFontScaling={false} style={[styles.counterValue, { color: ink, fontSize: z(30) }]} numberOfLines={1} adjustsFontSizeToFit>
        {piece.value}
      </Text>
      <View style={[styles.counterButton, button, { backgroundColor: shade(color, isLight(color) ? -0.12 : 0.16) }]}>
        <Text allowFontScaling={false} style={[styles.counterSign, { color: ink, fontSize: z(26), marginTop: z(-2) }]}>
          +
        </Text>
      </View>
      {piece.label ? (
        <Text allowFontScaling={false} style={[styles.counterLabel, { top: z(64), left: z(-20), right: z(-20), fontSize: z(16), textShadowRadius: z(3) }]} numberOfLines={1}>
          {piece.label}
        </Text>
      ) : null}
    </View>
  );
}

/**
 * A die in its own shape and color, shaded face by face. Rolled, it tumbles across from where it was: sliding to
 * a stop as it spins, bouncing lower each time, its faces flickering past slower and slower till it lands.
 */
function Die({
  piece,
  color: ownColor,
  rollKey,
  rollFrom,
  size,
  selected,
  angle,
}: {
  piece: TablePiece;
  color: string;
  rollKey: number;
  rollFrom?: { dx: number; dy: number; to?: { x: number; y: number } };
  size: number;
  selected: boolean;
  /**
   * Its turn on the table (degrees clockwise). The drawing isn't turned whole (its sides, shading and shadow would
   * turn too, as if seen from somewhere else): the die's shape is turned in it, still lit and seen from the top left.
   */
  angle: number;
}) {
  const OS = useContext(OversampleContext);
  const rim = useRingWidth(OS);
  const sides = piece.sides ?? 6;
  /**
   * In 3D, tumbling over its real faces as it's rolled: a d6 as a cube (see lib/cube3d), the rest but the d100 (a
   * ball as it is) as their own solids (see lib/polyhedra).
   */
  const in3D = useContext(Dice3DContext);
  const solid = in3D && sides === 6;
  const poly = in3D && SOLID_SIDES.includes(sides);
  /** Mid-roll: its gold rim (picked out) waits till it's settled, rather than wobbling round it as it goes. */
  const [rolling, setRolling] = useState(false);
  const [face, setFace] = useState<number | null>(null);
  /**
   * A roll's motion, all of it run on the animation thread (Reanimated): how far through it, eased (sliding and
   * spinning to a stop) and steady (for the bounces); and for a die in 3D, how far through its tumble (0 just
   * thrown, 1 at rest, eased; see SolidD6). Made afresh for each roll, already at its start, with how far back it
   * sets off from, in the very render that has it where it lands: so the first frame drawn shows it where it set off
   * from. (On React Native's own animations, run natively, a redraw as a roll began could put it out of place for a
   * frame before they caught up: a flash, wherever, at the start of every roll.)
   */
  const [motion, setMotion] = useState(() => ({ key: 0, dx: 0, dy: 0, travel: makeMutable(1), time: makeMutable(1), spun: makeMutable(1) }));
  // Only once it's where it lands: a roll can come a moment before the table that has it there does, and started
  // early it would tumble back from where it still was.
  const landed = !rollFrom?.to || (rollFrom.to.x === piece.x && rollFrom.to.y === piece.y);
  if (rollKey && landed && motion.key !== rollKey && !prefersReducedMotion()) {
    setMotion({
      key: rollKey,
      dx: rollFrom?.dx ?? 0,
      dy: rollFrom?.dy ?? 0,
      travel: makeMutable(0),
      time: makeMutable(0),
      spun: makeMutable(0),
    });
  }
  const { travel, time, spun } = motion;
  /** The roll it last tumbled for (each is played once, even if it's nudged off where it landed afterward). */
  const played = useRef(0);
  useLayoutEffect(() => {
    if (!motion.key || played.current === motion.key) return;
    played.current = motion.key;
    travel.set(withTiming(1, { duration: ROLL_MS, easing: ReEasing.out(ReEasing.cubic) }));
    time.set(withTiming(1, { duration: ROLL_MS, easing: ReEasing.linear }));
    // Its rim hidden till it's settled (before it's drawn: this is a layout effect).
    setRolling(true);
    const settled = setTimeout(() => setRolling(false), ROLL_MS);
    // A die in 3D tumbles over its real faces, settling as it lands.
    if (solid || poly) {
      spun.set(withTiming(1, { duration: ROLL_MS, easing: ReEasing.out(ReEasing.cubic) }));
      return () => {
        clearTimeout(settled);
        setRolling(false);
      };
    }
    // Faces flicker past, slower and slower, then it shows where it landed.
    let timer: ReturnType<typeof setTimeout>;
    let gap = ROLL_FACE_MS;
    let elapsed = 0;
    const next = () => {
      elapsed += gap;
      if (elapsed >= ROLL_MS - 60) {
        setFace(null);
        return;
      }
      setFace(rollDie(sides));
      gap *= ROLL_FACE_SLOWING;
      timer = setTimeout(next, gap);
    };
    timer = setTimeout(next, gap);
    // (Cut short, say if it's moved mid-roll: it shows where it landed, not a face it was flickering past.)
    return () => {
      clearTimeout(timer);
      clearTimeout(settled);
      setFace(null);
      setRolling(false);
    };
  }, [motion, sides, solid, poly, travel, time, spun]);
  const shown = face ?? piece.value;
  /** The player's own art for the face it shows, if it has some; then the rest of it is in the art's own color. */
  // (None on a die that takes none: a d4 or d8, even one given some before.)
  const faceArt = faceCount(piece) ? (piece.faces?.[shown - 1] ?? null) : null;
  const color = (faceArt && piece.faceColors?.[shown - 1]) || ownColor;
  // (Drawn on the canvas, clipped to its face, smoothed; a d6 in 3D draws each face's itself.)
  const artImage = useImage(faceArt && !solid ? imageUri(faceArt) : null);
  const { dx, dy } = motion;
  // It spins the way it's thrown (a die in 3D turns over in its own drawing instead, still lit from the same side).
  const turn = solid || poly ? 0 : (dx >= 0 ? 1 : -1) * 360 * ROLL_TURNS;
  const rollStyle = useAnimatedStyle(() => {
    const left = 1 - travel.value;
    return {
      transform: [
        { translateX: -dx * left },
        { translateY: -dy * left },
        { rotate: `${-turn * left}deg` },
        // Off the table and back, lower each bounce. (A die in 3D bounces in its own drawing: see `bounce`.)
        ...(solid || poly ? [] : [{ scale: interpolate(time.value, BOUNCE_AT, BOUNCE_SCALE) }]),
      ],
    };
  });
  const ink = isLight(color) ? '#2c2c2a' : '#ffffff';
  // Its shape turned as it lies, each face lit as it now faces (the one looking up, as evenly as ever).
  const flat = useMemo(() => dieShape(sides), [sides]);
  const shape = useMemo(
    () => ({
      outline: turned(flat.outline, angle),
      faces: flat.faces.map((f) => ({ pts: turned(f.pts, angle), light: f.pts === flat.front ? f.light : lightOf(turned(f.pts, angle)) })),
      front: turned(flat.front, angle),
      number: { ...flat.number, at: turned([flat.number.at], angle)[0] },
    }),
    [flat, angle],
  );
  const cube = useMemo(() => cubeAt(angle), [angle]);
  // A d6 in 3D: how it lies, and how this roll tumbles it (each frame of it worked out on the animation thread).
  const model = poly ? solidOf(sides) : null;
  const rest = useMemo(
    () => (model ? restingPolyTurn(model, piece.value, angle) : restingTurn(piece.value, angle)),
    [model, piece.value, angle],
  );
  const spin = useMemo(() => tumbleFor(rollKey || 1), [rollKey]);
  // Each face's own art (a d6's, in 3D, where any face can be seen as it tumbles).
  const artOf = (value: number) => (solid && faceCount(piece) ? (piece.faces?.[value - 1] ?? null) : null);
  const faceArts = [
    useImage(artOf(1) ? imageUri(artOf(1)!) : null),
    useImage(artOf(2) ? imageUri(artOf(2)!) : null),
    useImage(artOf(3) ? imageUri(artOf(3)!) : null),
    useImage(artOf(4) ? imageUri(artOf(4)!) : null),
    useImage(artOf(5) ? imageUri(artOf(5)!) : null),
    useImage(artOf(6) ? imageUri(artOf(6)!) : null),
  ];
  // The drawing, oversampled (see OVERSAMPLE), with room round it for the shadow.
  const px = size * OS;
  const pad = solid || poly ? SOLID_PAD : PAD;
  const canvas = px * (1 + pad * 2);
  // A 3D die's bounces, in its own drawing (about its middle): drawn afresh at each size, so it's sharp at them all.
  const middle = (0.5 + pad) * px;
  const bounce = useDerivedValue(() => {
    const scale = solid || poly ? interpolate(time.value, BOUNCE_AT, BOUNCE_SCALE) : 1;
    return [{ translateX: middle }, { translateY: middle }, { scale }, { translateX: -middle }, { translateY: -middle }];
  });
  const at = (p: Pt) => [(p[0] + pad) * px, (p[1] + pad) * px] as const;
  const path = (pts: Pt[]) => {
    const p = Skia.PathBuilder.Make();
    pts.forEach((pt, i) => (i ? p.lineTo(...at(pt)) : p.moveTo(...at(pt))));
    p.close();
    return p.build();
  };
  /** A shape with its corners rounded (each by up to `r`, in the 0–1 box), as a solid's edges are. */
  const rounded = (pts: Pt[], r: number) => {
    const p = Skia.PathBuilder.Make();
    const last = pts[pts.length - 1];
    p.moveTo(...at([(last[0] + pts[0][0]) / 2, (last[1] + pts[0][1]) / 2]));
    pts.forEach((pt, i) => {
      const next = pts[(i + 1) % pts.length];
      p.arcToTangent(...at(pt), ...at(next), r * px);
    });
    p.close();
    return p.build();
  };
  const shadow = <Shadow dx={2 * OS} dy={4 * OS} blur={4 * OS} color="rgba(0,0,0,0.45)" shadowOnly />;
  const edge = shade(color, -0.45);
  return (
    <Reanimated.View style={[StyleSheet.absoluteFill, rollStyle]}>
      <Canvas
        style={{
          position: 'absolute',
          width: canvas,
          height: canvas,
          left: (size - canvas) / 2,
          top: (size - canvas) / 2,
          transform: [{ scale: 1 / OS }],
        }}>
        <Group transform={bounce}>
        {solid ? (
          <SolidD6 rest={rest} spin={spin} spun={spun} color={color} ink={ink} arts={faceArts} px={px} size={size} OS={OS} rim={rim} rimmed={selected && !rolling} shadow={shadow} />
        ) : model ? (
          // Keyed by its kind: changed from a d10 to a d12, it starts fresh rather than keeping the d10's drawing state.
          <SolidPoly key={sides} model={model} rest={rest} spin={spin} spun={spun} color={color} ink={ink} px={px} OS={OS} rim={rim} rimmed={selected && !rolling} shadow={shadow} />
        ) : sides === 6 ? (
          <>
            {/*
              A cube seen from a little above and to the left: its top face, and its right and bottom sides slanting
              back to the far corner. One rounded outline round the whole cube, so its corners all meet; the sides
              are cut to it, and the top face's own rounded corners sit inside it.
            */}
            <Path path={rounded(cube.outline, CUBE_ROUND)} color={shade(color, -0.3)}>
              {shadow}
            </Path>
            <Path path={rounded(cube.outline, CUBE_ROUND)} color={shade(color, -0.3)} />
            <Group clip={rounded(cube.outline, CUBE_ROUND)}>
              {cube.sides.map((s, i) => (
                <Path key={i} path={path(s.pts)} color={shade(color, s.light)} />
              ))}
            </Group>
            <Path path={rounded(cube.top, CUBE_ROUND)} color={shade(color, 0.04)} />
            {/* The light catching the top face's edge. */}
            <Path path={rounded(cube.top, CUBE_ROUND)} color={shade(color, 0.35)} style="stroke" strokeWidth={0.8 * OS} opacity={0.5} />
            {selected && !rolling ? <Path path={rounded(cube.outline, CUBE_ROUND)} color={colors.accent} style="stroke" strokeWidth={rim} /> : null}
            {/* The player's own art for the face it shows, filling its top face, its corners rounded as the face's are, turned with it. */}
            {artImage ? (
              <Group transform={[{ rotate: (angle * Math.PI) / 180 }]} origin={vec(...at([CUBE_FACE.x + CUBE_FACE.size / 2, CUBE_FACE.y + CUBE_FACE.size / 2]))}>
                <Group clip={Skia.RRectXY(Skia.XYWHRect(...at([CUBE_FACE.x, CUBE_FACE.y]), CUBE_FACE.size * px, CUBE_FACE.size * px), CUBE_ROUND * px, CUBE_ROUND * px)}>
                  <SkImage image={artImage} x={at([CUBE_FACE.x, 0])[0]} y={at([0, CUBE_FACE.y])[1]} width={CUBE_FACE.size * px} height={CUBE_FACE.size * px} fit="cover" sampling={SMOOTH} />
                </Group>
              </Group>
            ) : null}
            {/* (Pips instead, without art.) */}
            {(faceArt ? [] : (PIPS[shown] ?? [])).map((cell) => {
              const pip = turned([[CUBE_FACE.x + CUBE_FACE.size * ((cell % 3) * 0.3 + 0.2), CUBE_FACE.y + CUBE_FACE.size * (Math.floor(cell / 3) * 0.3 + 0.2)]], angle, CUBE_MID)[0];
              const [cx, cy] = at(pip);
              return <Circle key={cell} cx={cx} cy={cy} r={0.085 * px} color={ink} />;
            })}
          </>
        ) : (
          <>
            <Path path={path(shape.outline)} color={color}>
              {shadow}
            </Path>
            {shape.faces.map((f, i) => (
              <Path key={i} path={path(f.pts)} color={shade(color, f.light)} />
            ))}
            {/* The player's own art on its front face, cut to the face's shape (it covers the face's box). */}
            {/* (Laid out on the unturned face, then turned with it, round the die's middle.) */}
            {artImage && flat.front.length ? (
              <Group transform={[{ rotate: (angle * Math.PI) / 180 }]} origin={vec(...at([0.5, 0.5]))}>
                <Group clip={path(flat.front)}>
                  <SkImage
                    image={artImage}
                    x={at([boundsOf(flat.front).x, 0])[0]}
                    y={at([0, boundsOf(flat.front).y])[1]}
                    width={boundsOf(flat.front).w * px}
                    height={boundsOf(flat.front).h * px}
                    fit="cover"
                    sampling={SMOOTH}
                  />
                </Group>
              </Group>
            ) : null}
            {shape.faces.map((f, i) => (
              <Path key={`e${i}`} path={path(f.pts)} color={edge} style="stroke" strokeWidth={0.6 * OS} opacity={0.35} />
            ))}
            {selected && !rolling ? <Path path={path(shape.outline)} color={colors.accent} style="stroke" strokeWidth={rim} /> : null}
          </>
        )}
        </Group>
      </Canvas>
      {sides === 6 || faceArt || poly ? null : (
        <Text
          allowFontScaling={false}
          style={[
            styles.dieValue,
            {
              color: ink,
              fontSize: shape.number.size * size,
              left: shape.number.at[0] * size - size / 2,
              top: shape.number.at[1] * size - shape.number.size * size * 0.62,
              width: size,
              // Turned as the die lies, round its own middle (where the number is).
              transform: [{ rotate: `${angle}deg` }],
            },
          ]}>
          {shown}
        </Text>
      )}
    </Reanimated.View>
  );
}

/**
 * A d6 as a cube in 3D (see lib/cube3d), drawn on the animation thread: its outline, rounded, under its shadow; the
 * sides that face the viewer, each lit as it faces; on each, its pips or the player's art (shaded as its side is),
 * its own square mapped onto it; and on the one facing the viewer most, its rounded face and the light along its
 * edge, as the flat d6 has. Every side has its own place, shown only while it faces the viewer, so a tumble is
 * worked out and drawn frame by frame there, with no React at all (`spun` runs it: 0 thrown, 1 at rest).
 */
function SolidD6({
  rest,
  spin,
  spun,
  color,
  ink,
  arts,
  px,
  size,
  OS,
  rim,
  rimmed,
  shadow,
}: {
  rest: Mat;
  spin: Tumble;
  spun: SharedValue<number>;
  color: string;
  ink: string;
  /** Each face's own art (1 to 6), if it has some. */
  arts: (SkiaImage | null)[];
  px: number;
  size: number;
  OS: number;
  /** The gold rim's width (see useRingWidth). */
  rim: SharedValue<number>;
  /** Its gold rim (picked out, and settled). */
  rimmed: boolean;
  shadow: ReactElement;
}) {
  const view = useDerivedValue(() => drawCubeSlots(tumblingTurn(rest, spin, spun.value)));
  const outline = useDerivedValue(() => {
    const pts = view.value.outline;
    const p = Skia.PathBuilder.Make();
    const last = pts[pts.length - 1];
    p.moveTo(((last[0] + pts[0][0]) / 2 + SOLID_PAD) * px, ((last[1] + pts[0][1]) / 2 + SOLID_PAD) * px);
    pts.forEach((pt, i) => {
      const next = pts[(i + 1) % pts.length];
      p.arcToTangent((pt[0] + SOLID_PAD) * px, (pt[1] + SOLID_PAD) * px, (next[0] + SOLID_PAD) * px, (next[1] + SOLID_PAD) * px, CUBE_ROUND * px);
    });
    p.close();
    return p.build();
  });
  // The side facing the viewer most (drawn biggest): it has the rounded face and the light along its edge.
  const front = useDerivedValue(() => {
    let best = -1;
    let most = 0;
    view.value.slots.forEach((s, i) => {
      const area = Math.abs(s.across[0] * s.down[1] - s.across[1] * s.down[0]);
      if (s.seen && area > most) {
        most = area;
        best = i;
      }
    });
    return best;
  });
  return (
    <>
      <Path path={outline} color={shade(color, -0.3)}>
        {shadow}
      </Path>
      <Group clip={outline}>
        {SIDE_VALUES.map((value, i) => (
          <SolidSideFill key={value} view={view} i={i} color={color} px={px} />
        ))}
      </Group>
      {SIDE_VALUES.map((value, i) => (
        <SolidSide key={value} view={view} front={front} i={i} value={value} color={color} ink={ink} art={arts[value - 1]} px={px} size={size} />
      ))}
      {rimmed ? <Path path={outline} color={colors.accent} style="stroke" strokeWidth={rim} /> : null}
    </>
  );
}

/** The dice drawn as their own solids in 3D (the d6 is a cube: see SolidD6; the d100 stays a ball). */
const SOLID_SIDES = [4, 8, 10, 12, 20];
/** Whether a die with that many sides is drawn in 3D, where dice are. */
const isSolid = (sides: number) => sides === 6 || SOLID_SIDES.includes(sides);
/** Each die's solid, made once. */
const solids = new Map<number, PolyModel>();
function solidOf(sides: number): PolyModel {
  if (!solids.has(sides)) solids.set(sides, polyModel(sides));
  return solids.get(sides)!;
}
/** The numbers on a solid die's faces: bold, drawn 100 tall and scaled to each face (made once). */
let numberFont: SkFont | null = null;
function NUMBER_FONT(): SkFont {
  if (!numberFont) numberFont = matchFont({ fontFamily: Platform.select({ ios: 'Helvetica Neue', default: 'sans-serif' }), fontSize: 100, fontWeight: 'bold' });
  return numberFont;
}

/**
 * A d4, d8, d10, d12 or d20 as its own solid in 3D (see lib/polyhedra), drawn on the animation thread as SolidD6
 * is: its outline under its shadow, the faces that face the viewer, each lit as it faces and edged, and on each its
 * number (a d4's at its corners), its own frame mapped onto it so it tilts and turns with it.
 */
function SolidPoly({
  model,
  rest,
  spin,
  spun,
  color,
  ink,
  px,
  OS,
  rim,
  rimmed,
  shadow,
}: {
  model: PolyModel;
  rest: Mat;
  spin: Tumble;
  spun: SharedValue<number>;
  color: string;
  ink: string;
  px: number;
  OS: number;
  rim: SharedValue<number>;
  rimmed: boolean;
  shadow: ReactElement;
}) {
  const view = useDerivedValue(() => drawPoly(model, tumblingTurn(rest, spin, spun.value)));
  const outline = useDerivedValue(() => {
    const p = Skia.PathBuilder.Make();
    view.value.outline.forEach((c, k) => (k ? p.lineTo((c[0] + SOLID_PAD) * px, (c[1] + SOLID_PAD) * px) : p.moveTo((c[0] + SOLID_PAD) * px, (c[1] + SOLID_PAD) * px)));
    p.close();
    return p.build();
  });
  return (
    <>
      <Path path={outline} color={shade(color, -0.3)}>
        {shadow}
      </Path>
      {model.faces.map((f, i) => (
        <SolidPolyFace key={i} view={view} i={i} labels={f.labels} sides={model.sides} color={color} ink={ink} px={px} OS={OS} />
      ))}
      {rimmed ? <Path path={outline} color={colors.accent} style="stroke" strokeWidth={rim} /> : null}
    </>
  );
}

/** A face of a solid die: filled in its shade and edged, its numbers on it (nothing while it faces away). */
function SolidPolyFace({
  view,
  i,
  labels,
  sides,
  color,
  ink,
  px,
  OS,
}: {
  view: SharedValue<{ slots: PolySlot[]; outline: Pt[]; top: number }>;
  i: number;
  labels: FaceLabel[];
  sides: number;
  color: string;
  ink: string;
  px: number;
  OS: number;
}) {
  const path = useDerivedValue(() => {
    const s = view.value.slots[i];
    const p = Skia.PathBuilder.Make();
    if (!s.seen) return p.build();
    s.corners.forEach((c, k) => (k ? p.lineTo((c[0] + SOLID_PAD) * px, (c[1] + SOLID_PAD) * px) : p.moveTo((c[0] + SOLID_PAD) * px, (c[1] + SOLID_PAD) * px)));
    p.close();
    return p.build();
  });
  const fill = useDerivedValue(() => shade(color, view.value.slots[i].light));
  const matrix = useDerivedValue(() => {
    const s = view.value.slots[i];
    return Skia.Matrix([s.across[0] * px, s.down[0] * px, (s.origin[0] + SOLID_PAD) * px, s.across[1] * px, s.down[1] * px, (s.origin[1] + SOLID_PAD) * px, 0, 0, 1]);
  });
  const seen = useDerivedValue(() => (view.value.slots[i].seen ? 1 : 0));
  return (
    <>
      <Path path={path} color={fill} />
      <Path path={path} color={shade(color, -0.45)} style="stroke" strokeWidth={0.6 * OS} opacity={0.35} />
      <Group matrix={matrix} opacity={seen}>
        {labels.map((l, k) => (
          <SolidPolyLabel key={k} view={view} i={i} label={l} sides={sides} ink={ink} />
        ))}
      </Group>
    </>
  );
}

/**
 * A number on a solid die's face, printed on it: shaded as its face is lit; the number it shows at full strength
 * and the rest faded, so it reads at a glance (a d4's, at its top corner, bigger too, the others fainter still).
 */
function SolidPolyLabel({
  view,
  i,
  label,
  sides,
  ink,
}: {
  view: SharedValue<{ slots: PolySlot[]; outline: Pt[]; top: number }>;
  i: number;
  label: FaceLabel;
  sides: number;
  ink: string;
}) {
  const font = NUMBER_FONT();
  // A 6 and a 9 marked, on dice that have both, so they're told apart whichever way up.
  const text = sides >= 9 && (label.value === 6 || label.value === 9) ? `${label.value}.` : String(label.value);
  const width = font.measureText(text).width;
  const shown = useDerivedValue(() => (view.value.top === label.value ? 1 : sides === 4 ? 0.35 : 0.6));
  const tint = useDerivedValue(() => shade(ink, view.value.slots[i].light));
  const transform = useDerivedValue(() => {
    const big = sides === 4 && view.value.top === label.value ? 1.35 : 1;
    return [{ translateX: label.x }, { translateY: label.y }, { rotate: (label.rot * Math.PI) / 180 }, { scale: (big * label.size) / 100 }];
  });
  return (
    <Group transform={transform} opacity={shown}>
      <SkText x={-width / 2} y={36} text={text} font={font} color={tint} />
    </Group>
  );
}

type CubeView = SharedValue<{ slots: SideSlot[]; outline: Pt[] }>;

/** A side of a 3D d6, filled in its shade (nothing while it faces away). */
function SolidSideFill({ view, i, color, px }: { view: CubeView; i: number; color: string; px: number }) {
  const path = useDerivedValue(() => {
    const s = view.value.slots[i];
    const p = Skia.PathBuilder.Make();
    if (!s.seen) return p.build();
    s.corners.forEach((c, k) => (k ? p.lineTo((c[0] + SOLID_PAD) * px, (c[1] + SOLID_PAD) * px) : p.moveTo((c[0] + SOLID_PAD) * px, (c[1] + SOLID_PAD) * px)));
    p.close();
    return p.build();
  });
  const fill = useDerivedValue(() => shade(color, view.value.slots[i].light));
  return <Path path={path} color={fill} />;
}

/**
 * What's on a side of a 3D d6, in its own square mapped onto it: its pips, or the player's art darkened or lightened
 * as the side's lit; and, the side facing the viewer most, its rounded face and the light along its edge.
 */
function SolidSide({
  view,
  front,
  i,
  value,
  color,
  ink,
  art,
  px,
  size,
}: {
  view: CubeView;
  front: SharedValue<number>;
  i: number;
  value: number;
  color: string;
  ink: string;
  art: SkiaImage | null;
  px: number;
  size: number;
}) {
  const matrix = useDerivedValue(() => {
    const s = view.value.slots[i];
    return Skia.Matrix([s.across[0] * px, s.down[0] * px, (s.origin[0] + SOLID_PAD) * px, s.across[1] * px, s.down[1] * px, (s.origin[1] + SOLID_PAD) * px, 0, 0, 1]);
  });
  const seen = useDerivedValue(() => (view.value.slots[i].seen ? 1 : 0));
  const isFront = useDerivedValue(() => (front.value === i ? 1 : 0));
  const fill = useDerivedValue(() => shade(color, view.value.slots[i].light));
  // Its pips printed on it: shaded as it's lit.
  const pipTint = useDerivedValue(() => shade(ink, view.value.slots[i].light));
  // Art shaded as its side is: darker turned from the light, a touch lighter turned to it.
  const tint = useDerivedValue(() => {
    const light = view.value.slots[i].light;
    return light < 0 ? `rgba(0, 0, 0, ${Math.min(0.65, -light * 1.1)})` : `rgba(255, 255, 255, ${Math.min(0.3, light * 0.8)})`;
  });
  const square = FACE_SQUARE_PATH();
  return (
    <Group matrix={matrix} opacity={seen}>
      <Group opacity={isFront}>
        <Path path={square} color={fill} />
        <Path path={square} color={shade(color, 0.35)} style="stroke" strokeWidth={0.8 / (CUBE_FACE.size * size)} opacity={0.5} />
      </Group>
      {art ? (
        <Group clip={square}>
          <SkImage image={art} x={0} y={0} width={1} height={1} fit="cover" sampling={SMOOTH} />
          <Path path={square} color={tint} />
        </Group>
      ) : (
        (PIPS[value] ?? []).map((cell) => (
          <Circle key={cell} cx={(cell % 3) * 0.3 + 0.2} cy={Math.floor(cell / 3) * 0.3 + 0.2} r={0.085 / CUBE_FACE.size} color={pipTint} />
        ))
      )}
    </Group>
  );
}

/**
 * A drawing for a piece `w` × `h` on the table, oversampled to stay sharp zoomed in (see OVERSAMPLE), with room
 * round it for a shadow. `at` takes a point in a 0–1 box over the piece to the drawing's own.
 */
function artFrame(w: number, h: number, OS: number, extra = 0) {
  // (At least as far as the shadow reaches, which is the same at any size: a small piece's would be cut off. More,
  // `extra`, for what reaches further: a thick token's side.)
  const pad = Math.max(Math.max(w, h) * PAD, SHADOW_ROOM) + extra;
  const cw = (w + pad * 2) * OS;
  const ch = (h + pad * 2) * OS;
  const at = (p: Pt) => [(p[0] * w + pad) * OS, (p[1] * h + pad) * OS] as const;
  return {
    style: {
      position: 'absolute' as const,
      width: cw,
      height: ch,
      left: -pad - (cw - (w + pad * 2)) / 2,
      top: -pad - (ch - (h + pad * 2)) / 2,
      transform: [{ scale: 1 / OS }],
    },
    at,
    /** A length across the piece (as a share of its width) in the drawing's own units. */
    len: (u: number) => u * w * OS,
    poly: (pts: Pt[]) => {
      const p = Skia.PathBuilder.Make();
      pts.forEach((pt, i) => (i ? p.lineTo(...at(pt)) : p.moveTo(...at(pt))));
      p.close();
      return p.build();
    },
  };
}

const pieceShadow = (OS: number) => <Shadow dx={2 * OS} dy={4 * OS} blur={4 * OS} color="rgba(0,0,0,0.45)" shadowOnly />;
/** How far a piece's shadow (see pieceShadow) reaches past it, at most: its drop, and its blur's spread. */
const SHADOW_ROOM = 16;

/** A shape with its corners rounded (by up to `r`, as a share of the piece's width), as a solid's edges are. */
function roundedPath(art: ReturnType<typeof artFrame>, pts: Pt[], r: number) {
  const p = Skia.PathBuilder.Make();
  const last = pts[pts.length - 1];
  p.moveTo(...art.at([(last[0] + pts[0][0]) / 2, (last[1] + pts[0][1]) / 2]));
  pts.forEach((pt, i) => p.arcToTangent(...art.at(pt), ...art.at(pts[(i + 1) % pts.length]), art.len(r)));
  p.close();
  return p.build();
}

/**
 * A round piece's whole body seen from a little above: its top circle at `c`, and its side running down and right
 * to the bottom circle (the two circles joined along their sides), so it reads as a solid disc, not two circles.
 */
function cylinderPath(c: readonly [number, number], r: number, d: readonly [number, number]) {
  const p = Skia.PathBuilder.Make();
  const len = Math.hypot(d[0], d[1]) || 1;
  const n = [(-d[1] / len) * r, (d[0] / len) * r];
  p.addCircle(c[0], c[1], r);
  p.addCircle(c[0] + d[0], c[1] + d[1], r);
  p.moveTo(c[0] + n[0], c[1] + n[1]);
  p.lineTo(c[0] + n[0] + d[0], c[1] + n[1] + d[1]);
  p.lineTo(c[0] - n[0] + d[0], c[1] - n[1] + d[1]);
  p.lineTo(c[0] - n[0], c[1] - n[1]);
  p.close();
  return p.build();
}

/** A shape made of overlapping parts as one outline, round its outside only (so a rim drawn on it skips the joins). */
function outsideOf(path: SkPath) {
  return Skia.Path.MakeFromOp(path, Skia.Path.Make(), PathOp.Union) ?? path;
}

/**
 * A gold coin: heads or tails, thick, with a milled edge (see coin.tsx, which the kit's coin page draws with too).
 * Tossed, it goes up and across to where it lands, turning over, and rocks on its rim as it settles. (Its rise is
 * up the table however it's turned, so it's its face that turns with it, not its view.)
 */
function Coin({
  piece,
  rollKey,
  rollFrom,
  size,
  selected,
  angle,
}: {
  piece: TablePiece;
  rollKey: number;
  rollFrom?: { dx: number; dy: number; to?: { x: number; y: number } };
  size: number;
  selected: boolean;
  angle: number;
}) {
  const OS = useContext(OversampleContext);
  const rim = useRingWidth(OS);
  // Only once it's where it lands (as a die waits: see Die).
  const landed = !rollFrom?.to || (rollFrom.to.x === piece.x && rollFrom.to.y === piece.y);
  const motion = useCoinMotion(piece.value, rollKey, landed, rollFrom, COIN_LEAD);
  const { dx, dy, key, tossed } = motion;
  // A toss is drawn on a canvas of its own, big enough for all of it, and redrawn each frame at full sharpness
  // (stretching the resting coin's drawing as it rose left it soft). The resting one is left where it set off from
  // for a moment, till the other has drawn, so there's no blink.
  const [up, setUp] = useState(0);
  const [down, setDown] = useState(0);
  const tossing = tossed && down !== key;
  const lifted = tossing && up === key;
  useEffect(() => {
    if (!tossed) return;
    const off = setTimeout(() => setUp(key), COIN_LEAD);
    const done = setTimeout(() => setDown(key), COIN_LEAD + COIN_MS + 30);
    return () => {
      clearTimeout(off);
      clearTimeout(done);
    };
  }, [key, tossed]);
  const art = artFrame(size, size, OS);
  const c = art.at([0.5, 0.5]);
  const r = art.len(0.49);
  // The player's own art for a side, if it has some (only if it takes face art: see faceCount); else the gold coin's.
  const owns = !!faceCount(piece);
  const goldHeads = useImage(COIN_HEADS);
  const goldTails = useImage(COIN_TAILS);
  const ownHeads = useImage(owns && piece.faces?.[0] ? imageUri(piece.faces[0]) : null);
  const ownTails = useImage(owns && piece.faces?.[1] ? imageUri(piece.faces[1]) : null);
  const heads = owns && piece.faces?.[0] ? { art: ownHeads, own: true } : { art: goldHeads };
  const tails = owns && piece.faces?.[1] ? { art: ownTails, own: true } : { art: goldTails };
  return (
    <>
      <View style={[StyleSheet.absoluteFill, { opacity: lifted ? 0 : 1, transform: tossing && !lifted ? [{ translateX: -dx }, { translateY: -dy }] : [] }]}>
        <Canvas style={art.style}>
          <Circle cx={c[0]} cy={c[1]} r={r} color="#000">
            {pieceShadow(OS)}
          </Circle>
          <CoinBody r={r} cx={c[0]} cy={c[1]} motion={motion} heads={heads} tails={tails} angle={angle} ring={selected ? { color: colors.accent, width: rim } : undefined} />
        </Canvas>
      </View>
      {tossing ? <TossedCoin key={key} size={size} motion={motion} heads={heads} tails={tails} angle={angle} selected={selected} /> : null}
    </>
  );
}

/** How long before a tossed coin leaves the table (while the canvas it flies on is drawn). */
const COIN_LEAD = 40;

/**
 * A coin in the air: one canvas over everywhere it goes (from where it set off, up, to where it lands), at its own
 * size in the piece's view, so the coin is drawn afresh at each size rather than a drawing of it stretched.
 */
function TossedCoin({
  size,
  motion,
  heads,
  tails,
  angle,
  selected,
}: {
  size: number;
  motion: CoinMotion;
  heads: CoinFace;
  tails: CoinFace;
  angle: number;
  selected: boolean;
}) {
  const { time, dx, dy } = motion;
  const rise = size * 0.75;
  const room = size * 0.75 + SHADOW_ROOM;
  // In the piece's own measure: where the canvas lies, and how big.
  const x0 = size / 2 - Math.max(dx, 0) - room;
  const y0 = size / 2 - Math.max(dy, 0) - rise - room;
  const w = Math.abs(dx) + room * 2;
  const h = Math.abs(dy) + rise + room * 2;
  // Drawn finer than a resting piece (the table's often zoomed well in on it), within what the phone can draw.
  const os = Math.max(1, Math.min(TOSS_OVERSAMPLE, MAX_CANVAS / Math.max(w, h)));
  const rest = [(size / 2 - x0) * os, (size / 2 - y0) * os] as const;
  const r = 0.49 * size * os;
  const rim = useRingWidth(os);
  // Carried across to where it lands, up off the table and back, coming a little closer at the top.
  const flight = useDerivedValue(() => {
    const left = (1 - time.value) ** 3;
    const air = Math.sin(Math.PI * time.value);
    return [
      { translateX: rest[0] - dx * left * os },
      { translateY: rest[1] - (dy * left + air * rise) * os },
      { scale: 1 + air * 0.18 },
      { translateX: -rest[0] },
      { translateY: -rest[1] },
    ];
  });
  // Its shadow stays on the table, drawing in under it while it's up.
  const shadow = useDerivedValue(() => {
    const left = (1 - time.value) ** 3;
    return [{ translateX: rest[0] - dx * left * os }, { translateY: rest[1] - dy * left * os }, { scale: 1 - Math.sin(Math.PI * time.value) * 0.35 }];
  });
  return (
    <Canvas style={{ position: 'absolute', width: w * os, height: h * os, left: x0 - (w * os - w) / 2, top: y0 - (h * os - h) / 2, transform: [{ scale: 1 / os }] }}>
      <Group transform={shadow}>
        <Circle cx={0} cy={0} r={r} color="#000">
          {pieceShadow(os)}
        </Circle>
      </Group>
      <Group transform={flight}>
        <CoinBody r={r} cx={rest[0]} cy={rest[1]} motion={motion} heads={heads} tails={tails} angle={angle} ring={selected ? { color: colors.accent, width: rim } : undefined} />
      </Group>
    </Canvas>
  );
}

/** How much bigger than it lies a tossed coin's canvas is drawn (see OVERSAMPLE). */
const TOSS_OVERSAMPLE = 4.5;

/** Words on the table: in its color, flat on the cloth (no shadow). */
function TextLabel({ piece, color, selected, k }: { piece: TablePiece; color: string; selected: boolean; k: number }) {
  const align = labelAlignOf(piece);
  const look = [styles.text, textLettering(piece), { color, textAlign: align, fontSize: TEXT_SIZE * k, lineHeight: TEXT_LINE * k }];
  // Without a box, each line as typed (see textLines), so it's drawn just as its room on the table was measured
  // (each free to run past the side away from its alignment, whose width is only worked out, rather than be cut short).
  const spill = -60 * k;
  const past = align === 'left' ? { marginRight: spill } : align === 'right' ? { marginLeft: spill } : { marginHorizontal: spill };
  const pad = textPad(piece);
  return (
    <View style={[styles.textBox, { borderRadius: 8 * k, paddingHorizontal: (6 + pad) * k, paddingVertical: pad * k }]}>
      {/* Its background, if it has one, as see-through as it's set. */}
      {piece.fill ? <View style={[StyleSheet.absoluteFill, { borderRadius: 8 * k, backgroundColor: piece.fill, opacity: piece.fillOpacity ?? 1 }]} /> : null}
      {selected ? <SelectionRing radius={8 * k} dashed /> : null}
      {piece.w ? (
        // In a box: its words wrapped by the phone, inside it, just as they were as they were typed.
        <Text allowFontScaling={false} style={look}>
          {piece.label || ' '}
        </Text>
      ) : (
        textLines(piece.label ?? '').map((line, i) => (
          <Text key={i} allowFontScaling={false} numberOfLines={1} style={[look, past]}>
            {line || ' '}
          </Text>
        ))
      )}
    </View>
  );
}

/** Text's lettering: bold unless it's set regular, slanted, underlined. */
export const textLettering = (p: Pick<TablePiece, 'regular' | 'italic' | 'underline'>) =>
  ({
    fontWeight: p.regular ? '400' : '700',
    fontStyle: p.italic ? 'italic' : 'normal',
    textDecorationLine: p.underline ? 'underline' : 'none',
  }) as const;

/** A first-player (or any) marker: a raised gold disc with a star, and its word on it. */
function Marker({ piece, color, size, selected }: { piece: TablePiece; color: string; size: number; selected: boolean }) {
  const OS = useContext(OversampleContext);
  const rim = useRingWidth(OS);
  const art = artFrame(size, size, OS);
  const c = art.at([0.5, 0.5]);
  const star = ring(10, 0.42, [0.5, 0.5]).map((p, i) => (i % 2 ? ([0.5 + (p[0] - 0.5) * 0.45, 0.5 + (p[1] - 0.5) * 0.45] as Pt) : p));
  const ink = shade(color, -0.6);
  return (
    <View style={StyleSheet.absoluteFill}>
      <Canvas style={art.style}>
        <Path path={cylinderPath(c, art.len(0.5), [art.len(0.04), art.len(0.05)])} color={shade(color, -0.45)}>
          {pieceShadow(OS)}
        </Path>
        <Path path={cylinderPath(c, art.len(0.5), [art.len(0.04), art.len(0.05)])} color={shade(color, -0.45)} />
        <Circle cx={c[0]} cy={c[1]} r={art.len(0.5)} color={color} />
        <Path path={art.poly(star)} color={shade(color, 0.3)} />
        <Path path={art.poly(star)} color={shade(color, -0.3)} style="stroke" strokeWidth={art.len(0.015)} opacity={0.6} />
        {selected ? <Circle cx={c[0]} cy={c[1]} r={art.len(0.52)} color={colors.accent} style="stroke" strokeWidth={rim} /> : null}
      </Canvas>
      {piece.label ? (
        <Text allowFontScaling={false} numberOfLines={1} adjustsFontSizeToFit style={[styles.markerText, { color: ink, fontSize: size * 0.26, lineHeight: size, width: size }]}>
          {piece.label}
        </Text>
      ) : null}
    </View>
  );
}

/** How many whole turns a spinner's arrow makes before it settles. */
const SPIN_TURNS = 3;

/** A spinner: a dial with an arrow. Spun, the arrow whirls round a few times and slows to where it points. */
function Spinner({ piece, color, rollKey, size, selected }: { piece: TablePiece; color: string; rollKey: number; size: number; selected: boolean }) {
  const OS = useContext(OversampleContext);
  const rim = useRingWidth(OS);
  const [turn] = useState(() => new Animated.Value(piece.value));
  // Where the arrow's turned to so far, in whole degrees round and round (it only ever goes clockwise).
  const total = useRef(piece.value);
  useEffect(() => {
    const now = total.current;
    const to = now + ((((piece.value - now) % 360) + 360) % 360) + (rollKey ? 360 * SPIN_TURNS : 0);
    total.current = to;
    if (!rollKey || prefersReducedMotion()) {
      turn.setValue(to);
      return;
    }
    Animated.timing(turn, { toValue: to, duration: ROLL_MS * 2, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [piece.value, rollKey, turn]);
  const rotate = useMemo(() => turn.interpolate({ inputRange: [0, 360], outputRange: ['0deg', '360deg'], extrapolate: 'extend' }), [turn]);
  const art = artFrame(size, size, OS);
  const c = art.at([0.5, 0.5]);
  const ticks = ring(8, 0.4, [0.5, 0.5]);
  const arrow: Pt[] = [
    [0.5, 0.1],
    [0.58, 0.3],
    [0.535, 0.3],
    [0.535, 0.62],
    [0.465, 0.62],
    [0.465, 0.3],
    [0.42, 0.3],
  ];
  return (
    <View style={StyleSheet.absoluteFill}>
      <Canvas style={art.style}>
        <Path path={cylinderPath(c, art.len(0.5), [art.len(0.02), art.len(0.03)])} color={shade(color, -0.4)}>
          {pieceShadow(OS)}
        </Path>
        <Path path={cylinderPath(c, art.len(0.5), [art.len(0.02), art.len(0.03)])} color={shade(color, -0.4)} />
        <Circle cx={c[0]} cy={c[1]} r={art.len(0.5)} color={color} />
        <Circle cx={c[0]} cy={c[1]} r={art.len(0.45)} color={shade(color, -0.15)} style="stroke" strokeWidth={art.len(0.012)} />
        {ticks.map((p, i) => {
          const q = art.at(p);
          return <Circle key={i} cx={q[0]} cy={q[1]} r={art.len(0.025)} color={shade(color, -0.45)} />;
        })}
        {selected ? <Circle cx={c[0]} cy={c[1]} r={art.len(0.52)} color={colors.accent} style="stroke" strokeWidth={rim} /> : null}
      </Canvas>
      <Animated.View style={[StyleSheet.absoluteFill, { transform: [{ rotate }] }]}>
        <Canvas style={art.style}>
          <Path path={art.poly(arrow)} color="#2c2c2a">
            <Shadow dx={OS} dy={2 * OS} blur={2 * OS} color="rgba(0,0,0,0.35)" />
          </Path>
          <Circle cx={c[0]} cy={c[1]} r={art.len(0.07)} color="#2c2c2a" />
          <Circle cx={c[0] - art.len(0.015)} cy={c[1] - art.len(0.015)} r={art.len(0.03)} color="#8a8a86" />
        </Canvas>
      </Animated.View>
    </View>
  );
}

/** How far down and to the right a playing piece's sides show (as a share of its size): its thickness. */
const PIECE_DEPTH: Pt = [0.06, 0.07];

/** A meeple, pawn, cube or disc: its shape raised a little off the cloth, its side showing below and to the right. */
function PlayingPiece({ piece, color, w, h, selected }: { piece: TablePiece; color: string; w: number; h: number; selected: boolean }) {
  const OS = useContext(OversampleContext);
  const rim = useRingWidth(OS);
  const art = artFrame(w, h, OS);
  const shape = piece.shape ?? 'meeple';
  // Each shape as outlines (several, drawn as one) and circles.
  const outlines: Pt[][] = [];
  const circles: { at: Pt; r: number }[] = [];
  if (shape === 'meeple') {
    circles.push({ at: [0.5, 0.2], r: 0.18 });
    outlines.push([
      [0.36, 0.33],
      [0.64, 0.33],
      [0.97, 0.47],
      [0.95, 0.6],
      [0.7, 0.57],
      [0.9, 0.96],
      [0.6, 0.96],
      [0.5, 0.77],
      [0.4, 0.96],
      [0.1, 0.96],
      [0.3, 0.57],
      [0.05, 0.6],
      [0.03, 0.47],
    ]);
  } else if (shape === 'pawn') {
    circles.push({ at: [0.5, 0.22], r: 0.17 });
    outlines.push(
      [
        [0.38, 0.36],
        [0.62, 0.36],
        [0.72, 0.8],
        [0.28, 0.8],
      ],
      [
        [0.12, 0.78],
        [0.88, 0.78],
        [0.88, 0.94],
        [0.12, 0.94],
      ],
    );
  }
  const sideColor = shade(color, -0.42);
  /** Its top: its parts, in its color. */
  const drawTop = () => (
    <>
      {outlines.map((o, i) => (
        <Path key={`o${i}`} path={art.poly(o)} color={color} />
      ))}
      {circles.map((ci, i) => {
        const q = art.at(ci.at);
        return <Circle key={`c${i}`} cx={q[0]} cy={q[1]} r={art.len(ci.r)} color={color} />;
      })}
    </>
  );
  if (shape === 'cube' || shape === 'disc') {
    // Solids drawn whole: a cube as the d6 is (top face, two sides slanting back, one rounded outline); a disc as
    // its top circle with its side joined on below and to the right.
    const c = art.at([0.47, 0.46]);
    const body = shape === 'cube' ? roundedPath(art, CUBE_OUTLINE, CUBE_ROUND) : cylinderPath(c, art.len(0.42), [art.len(0.06), art.len(0.08)]);
    const top = shape === 'cube' ? roundedPath(art, CUBE_TOP, CUBE_ROUND) : null;
    return (
      <View style={StyleSheet.absoluteFill}>
        <Canvas style={art.style}>
          <Path path={body} color={sideColor}>
            {pieceShadow(OS)}
          </Path>
          <Path path={body} color={sideColor} />
          {shape === 'cube' ? (
            <Group clip={body}>
              <Path path={art.poly(CUBE_BOTTOM)} color={shade(color, -0.55)} />
            </Group>
          ) : null}
          {top ? <Path path={top} color={color} /> : <Circle cx={c[0]} cy={c[1]} r={art.len(0.42)} color={color} />}
          {top ? (
            <Path path={top} color={shade(color, 0.3)} style="stroke" strokeWidth={art.len(0.02)} opacity={0.55} />
          ) : (
            <Circle cx={c[0]} cy={c[1]} r={art.len(0.42)} color={shade(color, 0.3)} style="stroke" strokeWidth={art.len(0.02)} opacity={0.55} />
          )}
          {/* (Round the outside only: a disc's body is its two circles and their join, overlapping.) */}
          {selected ? <Path path={outsideOf(body)} color={colors.accent} style="stroke" strokeWidth={rim} /> : null}
        </Canvas>
      </View>
    );
  }
  // A solid slab, as the cube and disc are: its top swept down and right to its foot, all one body, so its side
  // reads as solid all the way down (not a second copy behind it).
  const parts = (t: number, into: ReturnType<typeof Skia.PathBuilder.Make>) => {
    const dx = PIECE_DEPTH[0] * t;
    const dy = PIECE_DEPTH[1] * t;
    for (const o of outlines) into.addPath(art.poly(o.map((p) => [p[0] + dx, p[1] + dy] as Pt)));
    for (const ci of circles) {
      const q = art.at([ci.at[0] + dx, ci.at[1] + dy]);
      into.addCircle(q[0], q[1], art.len(ci.r));
    }
  };
  const sweep = Skia.PathBuilder.Make();
  for (let i = 0; i <= PIECE_SIDE_STEPS; i++) parts(i / PIECE_SIDE_STEPS, sweep);
  const body = outsideOf(sweep.build());
  const topOnly = Skia.PathBuilder.Make();
  parts(0, topOnly);
  const top = outsideOf(topOnly.build());
  return (
    <View style={StyleSheet.absoluteFill}>
      <Canvas style={art.style}>
        {/* Its shadow and side (the whole body, darker), then its top, lit along its edge as the cube's is. */}
        <Path path={body} color={sideColor}>
          {pieceShadow(OS)}
        </Path>
        <Path path={body} color={sideColor} />
        {drawTop()}
        <Path path={top} color={shade(color, 0.3)} style="stroke" strokeWidth={art.len(0.02)} opacity={0.55} />
        {selected ? <Path path={body} color={colors.accent} style="stroke" strokeWidth={rim} /> : null}
      </Canvas>
    </View>
  );
}
/** How many copies of a meeple's or pawn's top make up its side (enough that it's one smooth body). */
const PIECE_SIDE_STEPS = 10;

/**
 * A token: a raised disc (or rounded square) with the player's own picture on top, or plain in its color. One
 * standing for several shows how many.
 */
function Token({ baseOnly, ...props }: { piece: TablePiece; color: string; size: number; selected: boolean; k: number; baseOnly?: boolean }) {
  // Standing up: the token, plain, as its base, and its picture standing on it. (`baseOnly`: just the base, as a
  // standee's is drawn, its figure shown some other way: see StandeeModal.)
  const { piece } = props;
  const standing = (!!piece.standing && !!piece.image) || !!baseOnly;
  // (A standee's base: just its top, flat; its side's drawn as it's seen, below: see StandeeBase.)
  const base = standing ? { ...props, piece: { ...piece, image: undefined, thickness: 0 } } : props;
  const shape = tokenShapeOf(piece);
  const look = useContext(StandeeLookContext);
  const drawn =
    shape === 'cutout' && piece.image ? (
      <CutoutToken {...base} image={piece.image} />
    ) : shape === 'circle' || shape === 'square' || shape === 'cutout' ? (
      <RoundToken {...base} square={shape !== 'circle'} />
    ) : (
      <ShapedToken {...base} shape={shape} />
    );
  if (!standing) return drawn;
  return (
    <>
      <StandeeBase shape={shape} color={props.color} size={props.size} thickness={thicknessOf(piece)} angle={piece.angle ?? 0} look={look}>
        {drawn}
      </StandeeBase>
      {baseOnly || !piece.image ? null : <Standee image={piece.image} size={props.size} angle={piece.angle ?? 0} figure={piece.figure} look={look} />}
    </>
  );
}

/**
 * How the table's standees are seen (see standeeLook): their bases and figures each drawn this tall. None off a
 * table: as they are.
 */
export const StandeeLookContext = createContext({ base: 1, figure: 1 });

/** How deep a standee's base's side looks (a share of its width), at the usual thickness, seen from low down. */
const STANDEE_BASE_DEPTH = 0.09;
/** Room round a standee's base's side for it to turn into (a share of its width each way). */
const STANDEE_BASE_ROOM = 0.3;

/**
 * A standee's base as it's seen from the side (see standeeLook): its top (`children`, drawn flat) squashed up and
 * down the screen, and its side under it, straight down the screen and deeper the lower it's seen from, however it
 * and the table are turned.
 */
function StandeeBase({
  shape,
  color,
  size,
  thickness,
  angle,
  look,
  children,
}: {
  shape: TokenShape;
  color: string;
  size: number;
  thickness: number;
  angle: number;
  look: { base: number; figure: number };
  children: ReactNode;
}) {
  const OS = useContext(OversampleContext);
  const camera = useContext(CameraTurnContext);
  const fallback = useSharedValue(1);
  const zero = useSharedValue(0);
  const a = camera?.a ?? fallback;
  const b = camera?.b ?? zero;
  const squash = look.base;
  // Its side, as deep as it is thick, as much as it shows from this low.
  const depth = size * STANDEE_BASE_DEPTH * thickness * look.figure;
  const room = size * STANDEE_BASE_ROOM;
  // Its outline round its middle (its top's: see RoundToken's and ShapedToken's), in the base's own units.
  const outline = useMemo(() => tokenOutline(shape).map(([x, y]) => [(x - 0.5) * 0.96 * size, (y - 0.5) * 0.96 * size] as const), [shape, size]);
  const top = useAnimatedStyle(() => {
    // Turned to the screen, squashed, and turned back.
    const turn = Math.atan2(b.value, a.value) + (angle * Math.PI) / 180;
    return { transform: [{ rotate: `${-turn}rad` }, { scaleY: squash }, { rotate: `${turn}rad` }] };
  });
  const upright = useAnimatedStyle(() => {
    const turn = Math.atan2(b.value, a.value) + (angle * Math.PI) / 180;
    return { transform: [{ rotate: `${-turn}rad` }] };
  });
  // The side: its outline as seen (turned, squashed), copied a step at a time down to its foot, as one shape.
  const side = useDerivedValue(() => {
    const turn = Math.atan2(b.value, a.value) + (angle * Math.PI) / 180;
    const cos = Math.cos(turn);
    const sin = Math.sin(turn);
    const mid = size / 2 + room;
    const path = Skia.PathBuilder.Make();
    const steps = depth > 0 ? Math.max(2, Math.ceil(depth / Math.max(1, size * 0.01))) : 0;
    for (let i = 0; i <= steps; i++) {
      const drop = steps ? (depth * i) / steps : 0;
      outline.forEach(([x, y], j) => {
        const px = (mid + x * cos - y * sin) * OS;
        const py = (mid + (x * sin + y * cos) * squash + drop) * OS;
        if (j === 0) path.moveTo(px, py);
        else path.lineTo(px, py);
      });
      path.close();
    }
    return path.build();
  });
  const box = size + room * 2;
  const tall = box + depth;
  // (Drawn bigger and scaled down, as every piece is, to stay sharp zoomed in: see artFrame.)
  const canvas = { position: 'absolute' as const, width: box * OS, height: tall * OS, left: -(box * OS - box) / 2, top: -(tall * OS - tall) / 2, transform: [{ scale: 1 / OS }] };
  return (
    <>
      {depth > 0 ? (
        <Reanimated.View
          pointerEvents="none"
          // (Turned about the base's middle.)
          style={[{ position: 'absolute', left: -room, top: -room, width: box, height: tall, transformOrigin: [room + size / 2, room + size / 2, 0] }, upright]}>
          <Canvas style={canvas}>
            <Path path={side} color={shade(color, -0.45)}>
              {pieceShadow(OS)}
            </Path>
            <Path path={side} color={shade(color, -0.45)} />
          </Canvas>
        </Reanimated.View>
      ) : null}
      <Reanimated.View pointerEvents="none" style={[StyleSheet.absoluteFill, top]}>
        {children}
      </Reanimated.View>
    </>
  );
}

/**
 * The table camera's turn (its matrix's a and b, as SandboxTable keeps them), so what stands up on the table can
 * keep facing whoever's looking as it turns. None off the table (it faces up the screen).
 */
export const CameraTurnContext = createContext<{ a: SharedValue<number>; b: SharedValue<number> } | null>(null);

/**
 * A token's picture standing up on it, set on it as its figure says (see standeeFrame), with a soft shadow at its
 * feet, turned about the token's middle against the camera (and the token's own turn) so it stays upright on screen.
 */
function Standee({ image, size, angle, figure, look }: { image: string; size: number; angle: number; figure?: StandeeFigure; look: { base: number; figure: number } }) {
  const OS = useContext(OversampleContext);
  const camera = useContext(CameraTurnContext);
  const picture = useImage(imageUri(image));
  const f = standeeFrame(figure, picture ? picture.width() / Math.max(1, picture.height()) : undefined);
  const w = size * f.w;
  const h = size * f.h;
  // Its box, against the token's own (its middle at size / 2).
  const left = size / 2 + f.left * size;
  const top = size / 2 + f.top * size;
  const fallback = useSharedValue(0);
  const a = camera?.a ?? fallback;
  const b = camera?.b ?? fallback;
  // As the table's standees are seen: its feet where its squashed base puts them, its figure squashed from them.
  const feet = f.feet.y * size;
  const { base: squash, figure: tall } = look;
  const style = useAnimatedStyle(() => {
    const turn = camera ? Math.atan2(b.value, a.value) : 0;
    return {
      transform: [{ rotate: `${-turn - (angle * Math.PI) / 180}rad` }, { translateY: feet * squash }, { scaleY: tall }, { translateY: -feet }],
    };
  });
  // The picture fills its box (the box is its shape).
  const art = artFrame(w, h, OS);
  const [x0, y0] = art.at([0, 0]);
  const [x1, y1] = art.at([1, 1]);
  // Its shadow at its feet: a soft oval on the base.
  const [sx, sy] = art.at([0.5, 1 - (size * STANDEE_FEET * 0.4) / h]);
  const sw = art.len(Math.min(0.62, (0.8 * size) / w));
  // Turned about the token's middle, so where it stands on its base holds as the table turns.
  const origin = `${((size / 2 - left) / w) * 100}% ${((size / 2 - top) / h) * 100}%`;
  return (
    <Reanimated.View pointerEvents="none" style={[{ position: 'absolute', left, top, width: w, height: h, transformOrigin: origin }, style]}>
      <Canvas style={art.style}>
        {picture ? (
          <Group>
            <Oval x={sx - sw / 2} y={sy - sw * 0.14} width={sw} height={sw * 0.28} color="rgba(0,0,0,0.35)">
              <BlurMask blur={3 * OS} style="normal" />
            </Oval>
            <SkImage image={picture} x={x0} y={y0} width={x1 - x0} height={y1 - y0} sampling={SMOOTH}>
              <Shadow dx={1.5 * OS} dy={2 * OS} blur={2.5 * OS} color="rgba(0,0,0,0.35)" />
            </SkImage>
          </Group>
        ) : null}
      </Canvas>
    </Reanimated.View>
  );
}

/** A round token (or a rounded square one). */
function RoundToken({ piece, color, size, selected, k, square }: { piece: TablePiece; color: string; size: number; selected: boolean; k: number; square: boolean }) {
  const OS = useContext(OversampleContext);
  const rim = useRingWidth(OS);
  // (Room for a thick one's side, past the usual.)
  const art = artFrame(size, size, OS, tokenSideRoom(piece, size));
  const c = art.at([0.5, 0.5]);
  // Its side, as thick as it's set (none at all, flat).
  const thick = thicknessOf(piece);
  const depth = [art.len(TOKEN_DEPTH[0] * thick), art.len(TOKEN_DEPTH[1] * thick)] as const;
  const outline: Pt[] = [
    [0.02, 0.02],
    [0.98, 0.02],
    [0.98, 0.98],
    [0.02, 0.98],
  ];
  const squareSide: Pt[] = outline.map((p) => [p[0] + TOKEN_DEPTH[0] * thick, p[1] + TOKEN_DEPTH[1] * thick]);
  const body = square ? null : cylinderPath(c, art.len(0.48), depth);
  const sticker = isSticker(piece);
  // A picture covers the whole top, edge to edge (no rim of its color round it); a sticker sits a little inside it.
  // (Drawn here, smoothed, rather than as its own image view, which went jagged once the token was made small.)
  const picture = useImage(piece.image ? imageUri(piece.image) : null);
  const inset = sticker ? 0.1 : 0.02;
  const [px0, py0] = art.at([inset, inset]);
  const [px1, py1] = art.at([1 - inset, 1 - inset]);
  const pictureClip = sticker ? undefined : square ? roundedPath(art, outline, 0.14) : Skia.Path.Circle(c[0], c[1], art.len(0.5 - inset));
  return (
    <View style={StyleSheet.absoluteFill}>
      <Canvas style={art.style}>
        {square ? (
          <>
            <Path path={roundedPath(art, squareSide, 0.14)} color={shade(color, -0.45)}>
              {pieceShadow(OS)}
            </Path>
            <Path path={roundedPath(art, squareSide, 0.14)} color={shade(color, -0.45)} />
            <Path path={roundedPath(art, outline, 0.14)} color={color} />
          </>
        ) : (
          <>
            <Path path={body!} color={shade(color, -0.45)}>
              {pieceShadow(OS)}
            </Path>
            <Path path={body!} color={shade(color, -0.45)} />
            <Circle cx={c[0]} cy={c[1]} r={art.len(0.48)} color={color} />
          </>
        )}
        {/* A cut-out sits whole on the token, as a sticker would; any other picture fills its face. */}
        {picture ? (
          <Group clip={pictureClip}>
            <SkImage image={picture} x={px0} y={py0} width={px1 - px0} height={py1 - py0} fit={sticker ? 'contain' : 'cover'} sampling={SMOOTH} />
          </Group>
        ) : null}
        {selected ? (
          square ? (
            <Path path={roundedPath(art, outline, 0.14)} color={colors.accent} style="stroke" strokeWidth={rim} />
          ) : (
            <Circle cx={c[0]} cy={c[1]} r={art.len(0.5)} color={colors.accent} style="stroke" strokeWidth={rim} />
          )
        ) : null}
      </Canvas>
      <TokenCount n={piece.value} k={k} />
    </View>
  );
}

/**
 * Whether a token's picture sits whole on it, as a sticker would: a cut-out (with see-through parts) given before
 * tokens had shapes. One cropped to its shape (it has `tokenShape`) is cut to it, whatever it is.
 */
const isSticker = (piece: TablePiece) => !piece.tokenShape && isSeeThrough(piece.image);

/** How many a token stands for, on its corner (when it's more than one). */
function TokenCount({ n, k }: { n: number; k: number }) {
  if (n <= 1) return null;
  return (
    <View style={[styles.tokenCount, { right: -6 * k, top: -6 * k, minWidth: 24 * k, height: 24 * k, borderRadius: 12 * k, paddingHorizontal: 5 * k }]}>
      <Text allowFontScaling={false} style={[styles.tokenCountText, { fontSize: 14 * k }]}>
        {n}
      </Text>
    </View>
  );
}

/** A player's picture drawn smaller than it is stays smooth (blended from a mipmap), rather than jagged. */
const SMOOTH: SamplingOptions = { filter: FilterMode.Linear, mipmap: MipmapMode.Linear };

/** How far down and right a token's top is from its foot, as a share of its width, at the usual thickness. */
const TOKEN_DEPTH: Pt = [0.04, 0.06];
/** The room past a piece's usual a token needs for its side, thicker than the usual (none for one no thicker). */
const tokenSideRoom = (piece: TablePiece, size: number) => size * TOKEN_DEPTH[1] * Math.max(0, thicknessOf(piece) - 1);
/** How many copies of its outline make up a shaped token's side (enough that it reads as solid). */
const TOKEN_SIDE_STEPS = 6;

/**
 * A token cut to a shape of its own (a hexagon, a star...): a slab of its color seen from a little above, its sides
 * running down and right, with the player's picture on top, clipped to the shape (a cut-out sits whole on it).
 */
function ShapedToken({ piece, shape, color, size, selected, k }: { piece: TablePiece; shape: TokenShape; color: string; size: number; selected: boolean; k: number }) {
  const OS = useContext(OversampleContext);
  const rim = useRingWidth(OS);
  const picture = useImage(piece.image ? imageUri(piece.image) : null);
  const art = artFrame(size, size, OS, tokenSideRoom(piece, size));
  // Its top inside the box, room left for its sides down and right of it; its picture a little inside that.
  const fit = (p: Pt, s = 1, mid: Pt = [0.47, 0.46]): Pt => [mid[0] + (p[0] - 0.5) * 0.92 * s, mid[1] + (p[1] - 0.5) * 0.92 * s];
  const outline = tokenOutline(shape);
  const top = outline.map((p) => fit(p));
  const rounding = shape === 'star' ? 0.02 : 0.06;
  const at = (dx: number, dy: number) => roundedPath(art, top.map(([x, y]) => [x + dx, y + dy] as Pt), rounding);
  const face = at(0, 0);
  const side = shade(color, -0.45);
  // As thick as it's set (flat, no side at all).
  const thick = thicknessOf(piece);
  // (More copies of its outline for a thicker one, so its side still reads as solid.)
  const sideSteps = Math.ceil(TOKEN_SIDE_STEPS * Math.max(1, thick));
  const seeThrough = isSticker(piece);
  // The picture as it was cropped, covering the whole top (the shape on it as the cropper showed it), no rim of
  // its color round it; a sticker a little inside.
  const s = seeThrough ? 0.8 : 1;
  const [x0, y0] = art.at(fit([0, 0], s));
  const [x1, y1] = art.at(fit([1, 1], s));
  return (
    <View style={StyleSheet.absoluteFill}>
      <Canvas style={art.style}>
        <Path path={at(TOKEN_DEPTH[0] * thick, TOKEN_DEPTH[1] * thick)} color={side}>
          {pieceShadow(OS)}
        </Path>
        {thick
          ? Array.from({ length: sideSteps }, (_, i) => {
              const t = (1 - i / sideSteps) * thick;
              return <Path key={i} path={at(TOKEN_DEPTH[0] * t, TOKEN_DEPTH[1] * t)} color={side} />;
            })
          : null}
        <Path path={face} color={color} />
        {picture ? (
          <Group clip={seeThrough ? undefined : face}>
            <SkImage image={picture} x={x0} y={y0} width={x1 - x0} height={y1 - y0} fit={seeThrough ? 'contain' : 'cover'} sampling={SMOOTH} />
          </Group>
        ) : null}
        {selected ? <Path path={face} color={colors.accent} style="stroke" strokeWidth={rim} /> : null}
      </Canvas>
      <TokenCount n={piece.value} k={k} />
    </View>
  );
}

/** A cut-out token's side: its picture, darkened (so its edge keeps the picture's own colors, in shade). */
const SIDE_SHADE = [0.5, 0, 0, 0, 0, 0, 0.5, 0, 0, 0, 0, 0, 0.5, 0, 0, 0, 0, 0, 1, 0];

/**
 * A token cut out of its picture: its top the picture itself, whatever its outline, and its side that outline again,
 * darkened, running down and right of it as thick as the token's set (as ShapedToken's does).
 */
function CutoutToken({ piece, image, size, selected, k }: { piece: TablePiece; image: string; size: number; selected: boolean; k: number }) {
  const OS = useContext(OversampleContext);
  const rim = useRingWidth(OS);
  const picture = useImage(imageUri(image));
  const art = artFrame(size, size, OS, tokenSideRoom(piece, size));
  // Its top inside the box, room left for its side down and right of it (as ShapedToken's).
  const fit = (p: Pt): Pt => [0.47 + (p[0] - 0.5) * 0.92, 0.46 + (p[1] - 0.5) * 0.92];
  const [x0, y0] = art.at(fit([0, 0]));
  const [x1, y1] = art.at(fit([1, 1]));
  const thick = thicknessOf(piece);
  const sideSteps = Math.ceil(TOKEN_SIDE_STEPS * Math.max(1, thick));
  const at = (dx: number, dy: number, key: string | number, children?: ReactNode) =>
    picture ? (
      <SkImage key={key} image={picture} x={x0 + dx} y={y0 + dy} width={x1 - x0} height={y1 - y0} fit="contain" sampling={SMOOTH}>
        {children}
      </SkImage>
    ) : null;
  const down = (t: number) => [art.len(TOKEN_DEPTH[0] * t), art.len(TOKEN_DEPTH[1] * t)] as const;
  const [fx, fy] = down(thick);
  return (
    <View style={StyleSheet.absoluteFill}>
      <Canvas style={art.style}>
        {/* Its shadow, from its foot; then its side, a copy at a time from its foot up. */}
        {at(fx, fy, 'shadow', pieceShadow(OS))}
        {thick
          ? Array.from({ length: sideSteps + 1 }, (_, i) => {
              const [dx, dy] = down((1 - i / sideSteps) * thick);
              return at(dx, dy, i, <ColorMatrix matrix={SIDE_SHADE} />);
            })
          : null}
        {/* Picked out: its outline in gold, its own silhouette grown a rim's width all round under its top. */}
        {selected
          ? at(0, 0, 'ring', [<BlendColor key="gold" color={colors.accent} mode="srcIn" />, <Morphology key="grow" operator="dilate" radius={rim} />])
          : null}
        {at(0, 0, 'top')}
      </Canvas>
      <TokenCount n={piece.value} k={k} />
    </View>
  );
}

/**
 * A timer: a dial with the time left, and a ring round it running down. Tapped, it starts or pauses (see
 * toggleTimer); run out, it shows 0:00 in red and buzzes.
 */
function Timer({ piece, color, size, selected, k }: { piece: TablePiece; color: string; size: number; selected: boolean; k: number }) {
  const OS = useContext(OversampleContext);
  const rim = useRingWidth(OS);
  const running = piece.endsAt !== undefined;
  // The time now, only while it's running (it's read on a clock, never while drawing).
  const [now, setNow] = useState(0);
  useEffect(() => {
    if (!running) return;
    const tick = () => setNow(Date.now());
    const first = setTimeout(tick, 0);
    const clock = setInterval(tick, 250);
    return () => {
      clearTimeout(first);
      clearInterval(clock);
    };
  }, [running]);
  const left = running && now ? Math.max(0, (piece.endsAt! - now) / 1000) : (piece.left ?? piece.value);
  const done = running && now > 0 && left <= 0;
  // A buzz (twice) and its beeps as it runs out: only seen running out (still going when the table was opened), not
  // found already run out.
  const buzzed = useRef(false);
  const ticking = useRef(false);
  useEffect(() => {
    if (running && now > 0 && left > 0) ticking.current = true;
  }, [running, now, left]);
  useEffect(() => {
    if (done && !ticking.current) buzzed.current = true;
    if (done && !buzzed.current) {
      buzzed.current = true;
      haptics.warn();
      playSound('timerEnd');
      const again = setTimeout(haptics.warn, 450);
      return () => clearTimeout(again);
    }
    if (!done) buzzed.current = false;
  }, [done]);
  const art = artFrame(size, size, OS);
  const c = art.at([0.5, 0.5]);
  const r = art.len(0.4);
  const share = piece.value ? Math.min(1, left / piece.value) : 0;
  const runDown = Skia.PathBuilder.Make();
  runDown.addArc({ x: c[0] - r, y: c[1] - r, width: r * 2, height: r * 2 }, -90, 360 * share);
  const ink = isLight(color) ? '#2c2c2a' : '#ffffff';
  return (
    <View style={StyleSheet.absoluteFill}>
      <Canvas style={art.style}>
        <Path path={cylinderPath(c, art.len(0.5), [art.len(0.03), art.len(0.04)])} color={shade(color, isLight(color) ? -0.4 : 0.15)}>
          {pieceShadow(OS)}
        </Path>
        <Path path={cylinderPath(c, art.len(0.5), [art.len(0.03), art.len(0.04)])} color={shade(color, isLight(color) ? -0.4 : 0.15)} />
        <Circle cx={c[0]} cy={c[1]} r={art.len(0.5)} color={color} />
        <Circle cx={c[0]} cy={c[1]} r={r} color={shade(color, isLight(color) ? -0.15 : 0.18)} style="stroke" strokeWidth={art.len(0.07)} />
        <Path path={runDown.build()} color={done ? '#e24b4a' : colors.accent} style="stroke" strokeWidth={art.len(0.07)} strokeCap="round" />
        {selected ? <Circle cx={c[0]} cy={c[1]} r={art.len(0.52)} color={colors.accent} style="stroke" strokeWidth={rim} /> : null}
      </Canvas>
      <Text allowFontScaling={false} style={[styles.timerText, { color: done ? '#e24b4a' : ink, fontSize: size * 0.22, lineHeight: size, width: size }]}>
        {timerText(left)}
      </Text>
      {!running && !done && piece.left !== undefined ? (
        <Text allowFontScaling={false} style={[styles.timerHint, { color: ink, top: size * 0.66, width: size, fontSize: 9 * k }]}>
          paused
        </Text>
      ) : null}
    </View>
  );
}
/**
 * A zone, or a card spot: an area marked out on the cloth, under the cards (outlined, filled in, or dashed), its
 * name just over or under it (outside, so cards in it, or its fill, never hide it), at its left, middle or right.
 * An unlocked zone has a grip in its bottom-right corner that resizes it (a card spot takes its cards' size).
 */
function Zone({ piece, color, k }: { piece: TablePiece; color: string; k: number }) {
  const look = piece.look ?? 'outline';
  const spot = piece.kind === 'spot';
  return (
    <View
      style={[
        styles.zone,
        { borderWidth: 3 * k, borderRadius: (spot ? 8 : 12) * k },
        // Its edge a little see-through, or (filled) none, just its area filled in faintly (the cloth showing
        // through); its name solid. All of it as see-through as it's set.
        { borderColor: look === 'filled' ? 'transparent' : `${color}b3`, borderStyle: look === 'dashed' ? 'dashed' : 'solid' },
        look === 'filled' && { backgroundColor: `${color}38` },
        piece.opacity !== undefined && { opacity: piece.opacity },
      ]}>
      {piece.label && !piece.hideLabel ? (
        <Text
          allowFontScaling={false}
          numberOfLines={1}
          style={[
            styles.zoneLabel,
            { color, fontSize: LABEL_SIZE * k, left: 6 * k, right: 6 * k, textAlign: labelAlignOf(piece) },
            piece.labelBelow ? { top: '100%', marginTop: 4 * k } : { bottom: '100%', marginBottom: 4 * k },
          ]}>
          {piece.label}
        </Text>
      ) : null}
      {piece.locked || spot ? null : (
        <View
          style={[styles.zoneGrip, { borderColor: color, right: 4 * k, bottom: 4 * k, width: 18 * k, height: 18 * k, borderRightWidth: 3 * k, borderBottomWidth: 3 * k, borderBottomRightRadius: 6 * k }]}
        />
      )}
    </View>
  );
}

/**
 * A score pad: a sheet of paper with a column for each player, their name at its top, their points under it (a row
 * a round: the latest ones, unless it's scrolled back, with a thin bar at its side when there are more than show),
 * each one's total, and a + under it to add points. Unlocked, a grip in its bottom-right corner makes it taller or
 * shorter.
 */
function ScorePad({ piece, color, selected, k, flash }: { piece: TablePiece; color: string; selected: boolean; k: number; flash?: AddPress }) {
  const ink = isLight(color) ? '#2c2c2a' : '#ffffff';
  const rule = isLight(color) ? 'rgba(44,44,42,0.28)' : 'rgba(255,255,255,0.3)';
  const names = scoreNames(piece);
  const columns = scoreColumns(piece);
  const { start, rows, most } = scoreWindow(piece);
  const rowsH = rows * SCORE_ROW * k;
  // The scroll bar: how much of all the rows shows, and where.
  const all = rows + most;
  const bar = most ? { height: Math.max(8 * k, (rowsH * rows) / all), top: (SCORE_PAD + SCORE_HEAD) * k + (rowsH * start) / all } : null;
  return (
    <View
      style={[
        styles.scorePad,
        // A little see-through, as it's always on top (so the cards under it still show, faintly).
        { backgroundColor: color, borderRadius: 8 * k, borderWidth: k, borderColor: shade(color, isLight(color) ? -0.2 : 0.3), padding: (SCORE_PAD - 1) * k, opacity: 0.95 },
        // (Its edge is inside its room: the columns fill the rest exactly.)
      ]}>
      {selected ? <SelectionRing radius={8 * k} /> : null}
      <View style={styles.scoreColumns}>
        {names.map((name, i) => (
          <View
            key={i}
            style={[{ width: SCORE_COLUMN * k }, i > 0 && { borderLeftWidth: k, borderLeftColor: rule }]}>
            <View style={[styles.scoreCell, { height: SCORE_HEAD * k, borderBottomWidth: 2 * k, borderBottomColor: rule, paddingHorizontal: 4 * k }]}>
              <Text allowFontScaling={false} numberOfLines={1} adjustsFontSizeToFit style={[styles.scoreName, { color: ink, fontSize: 14 * k }]}>
                {name}
              </Text>
            </View>
            <View style={{ height: rowsH }}>
              {columns[i].points.slice(start, start + rows).map((n, j) => (
                <View key={j} style={[styles.scoreCell, { height: SCORE_ROW * k }]}>
                  <Text allowFontScaling={false} style={[styles.scorePoints, { color: ink, fontSize: 15 * k }]}>
                    {scoreText(n)}
                  </Text>
                </View>
              ))}
            </View>
            {/* Its total, ruled off above and below. */}
            <View style={[styles.scoreCell, { height: SCORE_TOTAL * k, borderTopWidth: 2 * k, borderTopColor: rule, borderBottomWidth: 2 * k, borderBottomColor: rule }]}>
              <Text allowFontScaling={false} numberOfLines={1} adjustsFontSizeToFit style={[styles.scoreTotal, { color: ink, fontSize: 19 * k }]}>
                {scoreText(columns[i].total)}
              </Text>
            </View>
          </View>
        ))}
      </View>
      {/* Under the totals, apart from them (no column lines): a shaded bar each, with a + to add points. */}
      <View style={[styles.scoreAddRow, { height: SCORE_ADD * k }]}>
        {names.map((_, i) => (
          <View key={i} style={[styles.scoreCell, { width: SCORE_COLUMN * k, paddingHorizontal: 3 * k, paddingTop: 5 * k }]}>
            <View style={[styles.scoreAdd, { alignSelf: 'stretch', height: 26 * k, borderRadius: 6 * k, backgroundColor: shade(color, isLight(color) ? -0.1 : 0.12) }]}>
              {/* Tapped: lit gold, fading away. */}
              {flash?.player === i ? <AddFlash key={flash.key} radius={6 * k} /> : null}
              {/* The +: two lines crossing, so it's exactly in the middle (a typed + sits on its font's line). */}
              <View style={{ width: 12 * k, height: 12 * k }}>
                <View style={[styles.scorePlusLine, { left: 0, top: 5 * k, width: 12 * k, height: 2 * k, borderRadius: k, backgroundColor: ink }]} />
                <View style={[styles.scorePlusLine, { left: 5 * k, top: 0, width: 2 * k, height: 12 * k, borderRadius: k, backgroundColor: ink }]} />
              </View>
            </View>
          </View>
        ))}
      </View>
      {bar ? <View style={[styles.scoreBar, { right: 2 * k, width: 3 * k, borderRadius: 1.5 * k, backgroundColor: rule, ...bar }]} /> : null}
      {piece.locked ? null : (
        <View
          style={[styles.zoneGrip, { borderColor: rule, right: 3 * k, bottom: 3 * k, width: 12 * k, height: 12 * k, borderRightWidth: 2 * k, borderBottomWidth: 2 * k, borderBottomRightRadius: 4 * k }]}
        />
      )}
    </View>
  );
}

/** A tap on a score pad's +: whose, and which tap it is (each one lights it afresh). */
export interface AddPress {
  player: number;
  key: number;
}

/** A tapped + lit gold, held a moment and fading away. */
function AddFlash({ radius }: { radius: number }) {
  const lit = useSharedValue(1);
  useEffect(() => {
    lit.set(withDelay(150, withTiming(0, { duration: 400 })));
  }, [lit]);
  const style = useAnimatedStyle(() => ({ opacity: lit.value }));
  return <Reanimated.View style={[StyleSheet.absoluteFill, { borderRadius: radius, backgroundColor: colors.accent }, style]} />;
}

/** A drawstring bag: a pouch, tied at its neck, raised a little off the cloth; how many cards are in it on a badge. */
function Bag({ piece, color, w, h, selected, k }: { piece: TablePiece; color: string; w: number; h: number; selected: boolean; k: number }) {
  const OS = useContext(OversampleContext);
  const rim = useRingWidth(OS);
  const art = artFrame(w, h, OS);
  const shift = (pts: Pt[]): Pt[] => pts.map((p) => [p[0] + PIECE_DEPTH[0], p[1] + PIECE_DEPTH[1]]);
  const body: Pt[] = [
    [0.14, 0.42],
    [0.32, 0.3],
    [0.68, 0.3],
    [0.86, 0.42],
    [0.96, 0.76],
    [0.84, 0.97],
    [0.16, 0.97],
    [0.04, 0.76],
  ];
  const top: Pt[] = [
    [0.28, 0.03],
    [0.72, 0.03],
    [0.63, 0.3],
    [0.37, 0.3],
  ];
  const tie: Pt[] = [
    [0.32, 0.24],
    [0.68, 0.24],
    [0.68, 0.33],
    [0.32, 0.33],
  ];
  // How many things are in it (a supply never runs out).
  const n = piece.supply ? '∞' : bagItems(piece).length;
  return (
    <View style={StyleSheet.absoluteFill}>
      <Canvas style={art.style}>
        <Path path={roundedPath(art, shift(body), 0.14)} color={shade(color, -0.45)}>
          {pieceShadow(OS)}
        </Path>
        <Path path={roundedPath(art, shift(body), 0.14)} color={shade(color, -0.45)} />
        <Path path={roundedPath(art, top, 0.06)} color={shade(color, -0.12)} />
        <Path path={roundedPath(art, body, 0.14)} color={color} />
        {/* The light catching its upper left. */}
        <Circle cx={art.at([0.36, 0.55])[0]} cy={art.at([0.36, 0.55])[1]} r={art.len(0.2)} color={shade(color, 0.18)} opacity={0.5} />
        <Path path={roundedPath(art, tie, 0.04)} color={shade(color, -0.5)} />
        {selected ? <Path path={roundedPath(art, body, 0.14)} color={colors.accent} style="stroke" strokeWidth={rim} /> : null}
      </Canvas>
      {n ? (
        <View style={[styles.tokenCount, { right: -6 * k, top: -6 * k, minWidth: 24 * k, height: 24 * k, borderRadius: 12 * k, paddingHorizontal: 5 * k }]}>
          <Text allowFontScaling={false} style={[styles.tokenCountText, { fontSize: 14 * k }]}>
            {n}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

/** A track: a row of numbered spaces, its marker on one of them (tapped, it moves to the space tapped). */
function Track({ piece, color, selected, k }: { piece: TablePiece; color: string; selected: boolean; k: number }) {
  const spaces = piece.spaces ?? 10;
  const first = piece.first ?? 1;
  const ink = isLight(color) ? '#2c2c2a' : '#ffffff';
  const marker = piece.markerColor ?? colors.accent;
  const markerInk = piece.markerColor ? (isLight(piece.markerColor) ? '#2c2c2a' : '#ffffff') : colors.accentText;
  return (
    <View
      style={[
        styles.track,
        { backgroundColor: color, borderColor: shade(color, isLight(color) ? -0.25 : 0.3), borderRadius: 12 * k, borderWidth: k },
        // Across, or standing up; its spaces in the order its numbers run (the other way, if flipped).
        piece.vertical ? { flexDirection: piece.reversed ? 'column-reverse' : 'column', paddingVertical: 8 * k } : { flexDirection: piece.reversed ? 'row-reverse' : 'row', paddingHorizontal: 8 * k },
      ]}>
      {selected ? <SelectionRing radius={12 * k} /> : null}
      {Array.from({ length: spaces }, (_, i) => (
        <View
          key={i}
          style={[
            styles.trackSpace,
            { width: 40 * k, height: 40 * k, borderRadius: 8 * k, backgroundColor: shade(color, isLight(color) ? -0.08 : 0.12) },
            piece.vertical ? { marginVertical: 2 * k } : { marginHorizontal: 2 * k },
          ]}>
          {/* The marker: filling its space, but for a hairline round it. */}
          {i === piece.value ? <View style={[styles.trackMarker, { width: 36 * k, height: 36 * k, borderRadius: 6 * k, backgroundColor: marker }]} /> : null}
          {piece.hideNumbers ? null : (
            <Text allowFontScaling={false} style={[styles.trackNumber, { fontSize: 16 * k, color: i === piece.value ? markerInk : ink }]}>
              {first + i}
            </Text>
          )}
        </View>
      ))}
    </View>
  );
}
/**
 * Custom art: the player's own picture at its own shape. A cut-out (see-through) shows just its subject, with a
 * shadow of the same outline under it; any other, as a print with slightly rounded corners and a shadow. Drawn from its
 * full picture, not one shrunk to its size on the table: zoomed in, it stays sharp (as cards' art does).
 */
function Art({ piece, w, h, selected, k }: { piece: TablePiece; w: number; h: number; selected: boolean; k: number }) {
  if (!piece.image) return <View style={styles.artMissing}>{selected ? <SelectionRing radius={6} dashed /> : null}</View>;
  const uri = imageUri(piece.image);
  const shadow = piece.shadow !== false;
  if (isSeeThrough(piece.image)) {
    return (
      <View style={StyleSheet.absoluteFill}>
        {/* Its shadow (if it has one): the same picture, darkened to a silhouette, a little down and right. */}
        {shadow ? <Image source={{ uri }} style={[StyleSheet.absoluteFill, styles.artShadow, { transform: [{ translateX: 2 * k }, { translateY: 4 * k }] }]} contentFit="contain" tintColor="#000" cachePolicy="memory-disk" allowDownscaling={false} /> : null}
        <Image source={{ uri }} style={StyleSheet.absoluteFill} contentFit="contain" cachePolicy="memory-disk" allowDownscaling={false} />
        {selected ? <SelectionRing radius={8 * k} dashed /> : null}
      </View>
    );
  }
  return (
    <View style={[styles.artPrint, { width: w, height: h, borderRadius: 6 * k }, !shadow && styles.artNoShadow]}>
      <Image source={{ uri }} style={[StyleSheet.absoluteFill, styles.artPrintImage, { borderRadius: 6 * k }]} contentFit="cover" cachePolicy="memory-disk" allowDownscaling={false} />
      {selected ? <SelectionRing radius={6 * k} dashed /> : null}
    </View>
  );
}
const styles = StyleSheet.create({
  piece: { position: 'absolute' },

  counter: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 8,
    borderRadius: 30,
    borderWidth: 1,
    boxShadow: '1px 3px 8px rgba(0, 0, 0, 0.45)',
  },
  counterButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  counterSign: { fontSize: 26, fontWeight: '600', marginTop: -2 },
  counterValue: { flex: 1, textAlign: 'center', fontSize: 30, fontWeight: '700' },
  counterLabel: {
    position: 'absolute',
    top: 64,
    left: -20,
    right: -20,
    textAlign: 'center',
    color: 'rgba(255,255,255,0.85)',
    fontSize: 16,
    fontWeight: '600',
    textShadowColor: 'rgba(0,0,0,0.6)',
    textShadowRadius: 3,
  },
  dieValue: { position: 'absolute', textAlign: 'center', fontWeight: '800', textShadowColor: 'rgba(0,0,0,0.25)', textShadowRadius: 2 },
  tokenCount: {
    position: 'absolute',
    right: -6,
    top: -6,
    minWidth: 24,
    height: 24,
    borderRadius: 12,
    paddingHorizontal: 5,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.accent,
  },
  tokenCountText: { color: colors.accentText, fontSize: 14, fontWeight: '800' },
  timerText: { position: 'absolute', left: 0, top: 0, textAlign: 'center', fontWeight: '800', fontVariant: ['tabular-nums'] },
  timerHint: { position: 'absolute', left: 0, textAlign: 'center', fontSize: 9, fontWeight: '700', opacity: 0.7 },
  zone: { flex: 1, borderWidth: 3, borderRadius: 12 },
  scorePad: { flex: 1, boxShadow: '1px 3px 8px rgba(0, 0, 0, 0.45)' },
  scoreColumns: { flex: 1, flexDirection: 'row' },
  scoreCell: { alignItems: 'center', justifyContent: 'center' },
  scoreName: { fontWeight: '700' },
  scorePoints: { fontWeight: '500', fontVariant: ['tabular-nums'] },
  scoreTotal: { fontWeight: '800', fontVariant: ['tabular-nums'] },
  scoreAddRow: { flexDirection: 'row' },
  scoreAdd: { alignItems: 'center', justifyContent: 'center' },
  scorePlusLine: { position: 'absolute' },
  scoreBar: { position: 'absolute' },
  artShadow: { opacity: 0.4, transform: [{ translateX: 2 }, { translateY: 4 }] },
  artPrint: { borderRadius: 6, boxShadow: '1px 3px 8px rgba(0, 0, 0, 0.45)' },
  artNoShadow: { boxShadow: 'none' },
  artPrintImage: { borderRadius: 6 },
  artMissing: { flex: 1, borderRadius: 6, backgroundColor: 'rgba(255,255,255,0.12)' },
  track: { flex: 1, alignItems: 'center', justifyContent: 'center', boxShadow: '1px 3px 8px rgba(0, 0, 0, 0.45)' },
  trackSpace: { width: 40, height: 40, marginHorizontal: 2, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  trackMarker: { position: 'absolute', boxShadow: '0px 1px 3px rgba(0, 0, 0, 0.45)' },
  trackNumber: { fontSize: 16, fontWeight: '800' },
  zoneLabel: { position: 'absolute', left: 6, right: 6, fontWeight: '700' },
  // Two short lines across the bottom-right corner, as a window's resize grip.
  zoneGrip: { position: 'absolute', right: 4, bottom: 4, width: 18, height: 18, borderRightWidth: 3, borderBottomWidth: 3, borderBottomRightRadius: 6 },
  markerText: { position: 'absolute', left: 0, top: 0, textAlign: 'center', fontWeight: '800', paddingHorizontal: 8 },
  textBox: { flex: 1, alignItems: 'center', justifyContent: 'center', borderRadius: 8 },
  text: { alignSelf: 'stretch', textAlign: 'center', fontSize: TEXT_SIZE, fontWeight: '700' },
});
