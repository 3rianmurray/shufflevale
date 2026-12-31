// Sandbox tables: a big open table, in the spirit of Tabletop Simulator. Decks are brought onto it from the
// player's list, several at once; cards lie anywhere, at any angle, singly or in stacks; four players' hands
// hold cards off the table; and a camera looks down on it all, moved, zoomed and turned with the fingers.
// Pure logic and maths here (no React, no phone), so it can be tested.

import type { OnlineRules } from './online/rules';
import type { TokenShape } from './tokenShapes';
import type { Deck } from './types';

// ---- The table ----

/** A card on a sandbox table or in a hand: which deck and card it is, and which way up it lies. */
export interface SandboxCard {
  /** This copy of the card (two copies of a card are different cards here). */
  iid: string;
  deckId: string;
  cardId: string;
  faceUp: boolean;
  /** It never stacks: nothing goes onto it, and it goes onto nothing (set from its menu). */
  solo?: boolean;
  /** Brought on by itself (with Add cards), not as part of a whole deck: gathered up as a single, not a deck. */
  single?: boolean;
  /** Drawn this much bigger (or smaller) than its deck's size on the table; none is its own size. Not in a hand. */
  scale?: number;
}

/** A pile of one or more cards lying somewhere on the table, all at one angle. Its last card is on top. */
export interface SandboxStack {
  id: string;
  /** Its middle, in table units. */
  x: number;
  y: number;
  /** Which way it's turned, in degrees clockwise, relative to the table. */
  angle: number;
  cards: SandboxCard[];
  /** It stays where it is: it can't be moved as a whole (cards still go on and come off it, and it still flips). */
  locked?: boolean;
  /** The group it's in (see groupItems): picked out, and moved, as one with the rest of it. */
  group?: string;
  /** Online, how many times it's been shuffled: how others' phones know to show it (see whatChanged). */
  shuffled?: number;
}

/**
 * How the camera sees the table: a table point (x, y) shows on screen at (a·x − b·y + tx, b·x + a·y + ty).
 * That's a zoom of √(a² + b²) and a turn of atan2(b, a), then a shift: no squashing or skewing, ever.
 */
export interface Camera {
  a: number;
  b: number;
  tx: number;
  ty: number;
}

export const HAND_COUNT = 4;

/**
 * What a piece on the table is, besides cards: a counter (a number to count up and down), a die, a coin, a text
 * label, a first-player marker, a spinner, a playing piece (a meeple, pawn, cube or disc: see PieceShape), a token
 * (round or square, plain or with a picture of the player's own), a timer, a zone (an area marked out on the cloth,
 * under the cards, that can line up the cards put in it), a card spot (a card's place marked out on the cloth: cards
 * put in it settle there, and it takes their size), a bag (cards dropped in, drawn out at random), a track (a row of
 * numbered spaces with a marker), custom art (the player's own picture, at its own shape), or a score pad (a column
 * of points for each player, added up).
 */
export type PieceKind = 'counter' | 'die' | 'coin' | 'text' | 'marker' | 'spinner' | 'meeple' | 'token' | 'timer' | 'zone' | 'spot' | 'bag' | 'track' | 'art' | 'score';

/** Whether a piece is marked out on the cloth, under the cards: a zone or a card spot. */
export const onCloth = (p: Pick<TablePiece, 'kind'>) => p.kind === 'zone' || p.kind === 'spot';

/** Where a zone's or card spot's name sits along its edge. */
export type LabelAlign = 'left' | 'center' | 'right';

/** A playing piece's shape. */
export type PieceShape = 'meeple' | 'pawn' | 'cube' | 'disc';
/** How a zone's drawn: its outline, filled in, or a dashed outline. */
export type ZoneLook = 'outline' | 'filled' | 'dashed';
export const PIECE_SHAPES: { shape: PieceShape; name: string }[] = [
  { shape: 'meeple', name: 'Meeple' },
  { shape: 'pawn', name: 'Pawn' },
  { shape: 'cube', name: 'Cube' },
  { shape: 'disc', name: 'Disc' },
];

/** A piece on the table that isn't a card: always upright on the table, above the cards. */
export interface TablePiece {
  id: string;
  kind: PieceKind;
  /** Its middle, in table units. */
  x: number;
  y: number;
  /**
   * A counter's number; the face a die last landed on; a coin's side (1 heads, 2 tails); where a spinner's arrow
   * points (degrees clockwise from up).
   */
  value: number;
  /** A die's number of faces (see DIE_SIDES). */
  sides?: number;
  /** What a counter counts (e.g. Life), shown under it; a text label's words; what a marker says (e.g. 1st). */
  label?: string;
  /** A playing piece's shape. */
  shape?: PieceShape;
  /**
   * Custom art's place among the cards: the stack it lies just over (it's drawn after that one, under any after it),
   * or none for under every card. Everything else that isn't a zone lies over every card.
   */
  over?: string;
  /** Custom art's turn on the table, in degrees clockwise (as a stack's). */
  angle?: number;
  /**
   * A token's (or custom art's) picture (a saved picture's path), and a token's shape (see tokenShapeOf: one from
   * before there were shapes is square if `square`, round otherwise).
   */
  image?: string;
  /**
   * Custom art cut out of its picture: what it was before (its picture, its size, and how far its middle moved, in
   * the art's own units before its scale and turn), so it can be restored.
   */
  cutFrom?: { image: string; w: number; h: number; lx: number; ly: number };
  square?: boolean;
  tokenShape?: TokenShape;
  /** How thick a token is, as a share of the usual (0 for flat, up to MAX_THICKNESS in tokenShapes.ts); none for the usual. */
  thickness?: number;
  /** A token whose picture stands up on it, as a cardboard figure on its base does, facing whoever's looking. */
  standing?: boolean;
  /** A standing token's figure: how it's set on its base (see standeeFrame). */
  figure?: StandeeFigure;
  /** A standee's picture as it was before it was cut out of its background, to put back (not kept in files). */
  uncut?: string;
  /** A running timer: when it runs out (ms since 1970). A paused one: how many seconds it had left. */
  endsAt?: number;
  left?: number;
  /** A zone's (or card spot's, or custom art's) own size (table units, before its scale), and how a zone's drawn. */
  w?: number;
  h?: number;
  look?: ZoneLook;
  /** A zone that lines up the cards put in it: each settles in the free place nearest where it's let go. */
  grid?: boolean;
  /**
   * Where a zone's or card spot's name sits: along its edge (none for its own: a zone's on the left, a card spot's in
   * the middle), and under it rather than over it.
   */
  labelAlign?: LabelAlign;
  labelBelow?: boolean;
  /** Text's lettering: not bold (it's bold unless this is set), slanted, underlined. */
  regular?: boolean;
  italic?: boolean;
  underline?: boolean;
  /** Text's background: its color (none: the cloth shows through), how see-through it is (0.1 to 1), and the room round its words (table units). */
  fill?: string;
  fillOpacity?: number;
  pad?: number;
  /** A zone's or card spot's name isn't shown (it keeps it, for when it's shown again). */
  hideLabel?: boolean;
  /** How see-through a zone or card spot is drawn (0.1 to 1; none for 1). */
  opacity?: number;
  /** A score pad's players' names (one column each), and the points written down, in the order they were. */
  names?: string[];
  scores?: { player: number; points: number }[];
  /** How many rows of points a score pad shows (none for SCORE_ROWS), and how many it's scrolled back from the latest. */
  rows?: number;
  scroll?: number;
  /**
   * A zone (or text) that stays put: dragged, the table moves instead. A locked zone's table works as if it weren't\n   * there; a hold still gives either's options, and text can still be tapped to change it.
   */
  locked?: boolean;
  /** The group it's in (see groupItems): picked out, and moved, as one with the rest of it. */
  group?: string;
  /** What's in a bag, bottom first (the top is drawn first), as a stack's cards are. */
  items?: BagItem[];
  /** A bag that's an endless supply of one thing: each drawn is a fresh one of it. */
  supply?: BagItem;
  /** What was in a bag before it held pieces too (only cards): read as its items. */
  cards?: SandboxCard[];
  /** A track's number of spaces, and the number its first space shows (its marker's space is its value, from 0). */
  spaces?: number;
  first?: number;
  /** A track standing up (its spaces top to bottom), and one whose numbers run the other way (right to left, or bottom to top). */
  vertical?: boolean;
  reversed?: boolean;
  /** A track whose spaces show no numbers (just the marker on them). */
  hideNumbers?: boolean;
  /** A track's marker's color (one of PIECE_COLORS), or none for the app's gold. */
  markerColor?: string;
  /** Its color (one of PIECE_COLORS), or none for its own (see defaultPieceColor). */
  color?: string;
  /** Drawn this much bigger (or smaller) than PIECE_SIZE; none is its own size. */
  scale?: number;
  /** Custom art with its drop shadow turned off (none, the default, has one). */
  shadow?: boolean;
  /** Custom art that moves alone, leaving what's on it (none, the default, carries it: see ridersOf). */
  carry?: boolean;
  /** A die that rolls where it lies (spinning and bouncing), rather than tumbling across the table. */
  rollInPlace?: boolean;
  /** Online, how many times it's been rolled (flipped, spun): how others' phones know to show it (see whatChanged). */
  rolled?: number;
  /**
   * The player's own art for a die's faces (1 up) or a coin's (heads, then tails): a saved picture's path for each,
   * or null for the standard face. None when every face is standard (see faceCount).
   */
  faces?: (string | null)[];
  /** Each face's art's own color (its average), which the rest of a die takes while that face is up; null for none. */
  faceColors?: (string | null)[];
}

/** How many faces a piece's own art can be given for: a six-sided die's six, a coin's two; none for anything else. */
export function faceCount(p: Pick<TablePiece, 'kind' | 'sides'>): number {
  if (p.kind === 'coin') return 2;
  return p.kind === 'die' && (p.sides ?? 6) === 6 ? 6 : 0;
}

/**
 * A piece's faces (and their colors) with face `i` (from 0) given a picture and its color, or put back to standard
 * (null): none once every face is standard.
 */
export function withFace(p: TablePiece, i: number, picture: string | null, color: string | null = null): Pick<TablePiece, 'faces' | 'faceColors'> {
  const n = faceCount(p);
  const faces = Array.from({ length: n }, (_, k) => (k === i ? picture : (p.faces?.[k] ?? null)));
  const faceColors = Array.from({ length: n }, (_, k) => (k === i ? (picture ? color : null) : (p.faceColors?.[k] ?? null)));
  return faces.some(Boolean) ? { faces, faceColors: faceColors.some(Boolean) ? faceColors : undefined } : { faces: undefined, faceColors: undefined };
}

/** The colors a counter or die can be, by name. */
export const PIECE_COLORS = {
  Ivory: '#f4f1e8',
  Black: '#2c2c2a',
  Red: '#e24b4a',
  Orange: '#ef9f27',
  Yellow: '#f2d04a',
  Green: '#639922',
  Teal: '#1d9e75',
  Blue: '#378add',
  Purple: '#7f77dd',
  Pink: '#d4537e',
  Gold: '#d4a72c',
  Silver: '#b9bcc2',
} as const;

/** A piece's own color, when none's been chosen: dark for a counter, ivory for a d6, and its own for each other die. */
export function defaultPieceColor(p: Pick<TablePiece, 'kind' | 'sides'>): string {
  if (p.kind === 'counter') return '#14202a';
  if (p.kind === 'coin' || p.kind === 'marker') return PIECE_COLORS.Gold;
  if (p.kind === 'text' || p.kind === 'spinner') return PIECE_COLORS.Ivory;
  if (p.kind === 'meeple') return PIECE_COLORS.Red;
  if (p.kind === 'token') return '#d9d2c4';
  if (p.kind === 'timer') return '#14202a';
  if (p.kind === 'zone' || p.kind === 'spot' || p.kind === 'score') return PIECE_COLORS.Ivory;
  if (p.kind === 'bag') return '#8a5a3c';
  if (p.kind === 'track') return '#14202a';
  const own: Record<number, string> = { 4: PIECE_COLORS.Green, 6: PIECE_COLORS.Ivory, 8: PIECE_COLORS.Blue, 10: PIECE_COLORS.Purple, 12: PIECE_COLORS.Pink, 20: PIECE_COLORS.Red };
  return own[p.sides ?? 6] ?? PIECE_COLORS.Ivory;
}

export interface SandboxTable {
  id: string;
  name: string;
  /** In drawing order: later stacks lie on top of earlier ones. */
  stacks: SandboxStack[];
  /** The four players' hands, each in order left to right. */
  hands: SandboxCard[][];
  handNames: string[];
  /** Cards put down snap into an invisible grid (cards already lying where they are stay put). */
  snapToGrid?: boolean;
  /** The camera stays put: sliding, zooming and turning the table do nothing (cards still move). */
  lockCamera?: boolean;
  /** The view keeps its turn: two fingers still slide and zoom it, but don't turn it. */
  lockRotation?: boolean;
  /** How this table's standees are seen, -1 to 1 (none: 0): toward -1 their bases flatten, toward 1 their figures do (see standeeLook). */
  standeeTilt?: number;
  /** The table's theme (a key of TABLE_THEMES in tableThemes.ts): its cloth, and a tray to go with it. None is the classic felt. */
  background?: string;
  /** The grid's lines are drawn (snapping is separate: see snapToGrid). */
  showGrid?: boolean;
  /** The grid's spacing, in table units, or none for GRID_STEP. */
  gridStep?: number;
  /** The hands' tray is hidden: the table runs to the bottom of the screen (the hands keep their cards). */
  hideHands?: boolean;
  /** Stacks don't show how many cards they hold. */
  hideCounts?: boolean;
  /**
   * Stacks drawn a little off true, each by its own few units and a degree or so, as real cards lie (see messedStack).
   * Only how they look: where they are, and their turn, stay as they were.
   */
  messy?: boolean;
  /** The groups locked in place (see groupItems): none of a group is moved, though each still works as itself. */
  lockedGroups?: string[];
  /** Cards taken off the table, kept to put back (newest last). */
  trash?: SandboxCard[];
  /** Custom things (art, tokens, dice with their own faces) taken off the table, kept with the trash to be put back. Newest last. */
  trashPieces?: TablePiece[];
  /** Counters and dice, in drawing order (later ones on top), above every card. */
  pieces?: TablePiece[];
  /** The camera as it was left, or none yet (it starts looking at the middle of the table). */
  camera?: Camera;
  /** The part of the table a ready-made layout lies in: the camera starts on it (and goes back to it on reset). */
  focus?: Area;
  /** Online, what its guests can do (see online/rules). */
  rules?: OnlineRules;
  /** Online, taking turns: whose it is (their seat; the next player's, if they've gone). */
  turnOf?: number;
  /** Online, the host's save point: everything on it as it was then, to go back to. Only on their phone. */
  savePoint?: Pick<SandboxTable, 'stacks' | 'hands' | 'pieces' | 'trash' | 'trashPieces' | 'lockedGroups'>;
  /** The table it is (from a file): that table's own id where it was made, as a deck's `origin`. */
  origin?: string;
  createdAt: number;
  updatedAt: number;
}

/** The table's size, in table units, with (0, 0) its top-left corner. */
export const TABLE_W = 3600;
export const TABLE_H = 2400;
/** How wide a standard (poker size) card is on the table, in table units: other cards are to the same scale. */
export const CARD_W = 100;
/** Table units per millimeter of a real card (a standard card is 63.5 mm wide). */
export const UNITS_PER_MM = CARD_W / 63.5;

/** A new, empty table. */
export function newSandbox(id: string, name: string, now: number): SandboxTable {
  return {
    id,
    name,
    stacks: [],
    hands: Array.from({ length: HAND_COUNT }, () => []),
    handNames: Array.from({ length: HAND_COUNT }, (_, i) => `Hand ${i + 1}`),
    // Charcoal, the default theme (see tableThemes.ts).
    background: 'charcoal',
    createdAt: now,
    updatedAt: now,
  };
}

// ---- A messy table ----

/** How far off true a messy table's stacks are drawn, at most: table units each way, and degrees. */
export const MESS_SHIFT = 3;
export const MESS_TURN = 1.5;

/** A number from 0 to 1 for a string, the same each time (FNV-1a, then mixed). */
function unitHash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  h = Math.imul(h ^ (h >>> 15), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/**
 * How a stack lies on a messy table: off true by its bottom card's own small shift and turn (so the pile keeps its
 * look as cards come and go on top, and a card keeps its own when moved on its own).
 */
export function messOf(s: Pick<SandboxStack, 'cards'>): { dx: number; dy: number; turn: number } {
  const seed = s.cards[0]?.iid ?? '';
  const spread = (k: string) => unitHash(seed + k) * 2 - 1;
  return { dx: spread('x') * MESS_SHIFT, dy: spread('y') * MESS_SHIFT, turn: spread('a') * MESS_TURN };
}

const messed = new WeakMap<SandboxStack, SandboxStack>();
/** A stack as drawn on a messy table (the same object each time for the same stack, so drawing it again is cheap). */
export function messedStack(s: SandboxStack): SandboxStack {
  const known = messed.get(s);
  if (known) return known;
  const m = messOf(s);
  const drawn = { ...s, x: s.x + m.dx, y: s.y + m.dy, angle: s.angle + m.turn };
  messed.set(s, drawn);
  return drawn;
}

// ---- Turning ----

/** An angle, in degrees, brought into −180 < a ≤ 180. */
export function normalizeAngle(a: number): number {
  const r = ((((a + 180) % 360) + 360) % 360) - 180;
  return r === -180 ? 180 : r;
}

/** The step turned cards snap to (relative to the table), and how close they must come to be snapped. */
export const SNAP_STEP = 45;
export const SNAP_RANGE = 4;

/** A card's angle, snapped to the nearest 45° of the table if it's within a few degrees of it; else as it is. */
export function snapAngle(angle: number, step = SNAP_STEP, range = SNAP_RANGE): number {
  const nearest = Math.round(angle / step) * step;
  return Math.abs(angle - nearest) <= range ? normalizeAngle(nearest) : normalizeAngle(angle);
}

// ---- The camera ----

/** Where a table point shows on screen. */
export function toScreen(c: Camera, x: number, y: number) {
  return { x: c.a * x - c.b * y + c.tx, y: c.b * x + c.a * y + c.ty };
}

/** Which table point is at a screen point. */
export function toTable(c: Camera, x: number, y: number) {
  const k = c.a * c.a + c.b * c.b;
  const dx = x - c.tx;
  const dy = y - c.ty;
  return { x: (c.a * dx + c.b * dy) / k, y: (c.a * dy - c.b * dx) / k };
}

export const cameraZoom = (c: Camera) => Math.hypot(c.a, c.b);
/** The camera's turn, in degrees clockwise. */
export const cameraAngle = (c: Camera) => (Math.atan2(c.b, c.a) * 180) / Math.PI;

/**
 * The camera kept over the table: the table point in the middle of the view (`mid`, on screen) never leaves the
 * table, so it can't be slid off into the dark round it. Zoom and turn are kept; only the slide is held back.
 */
export function keepTableInView(c: Camera, mid: { x: number; y: number }): Camera {
  const p = toTable(c, mid.x, mid.y);
  const x = Math.min(TABLE_W, Math.max(0, p.x));
  const y = Math.min(TABLE_H, Math.max(0, p.y));
  if (x === p.x && y === p.y) return c;
  const s = toScreen(c, x, y);
  return { ...c, tx: c.tx + mid.x - s.x, ty: c.ty + mid.y - s.y };
}

/**
 * How much further a moved group must go to stay on the table, as one thing let go there would: every middle in it
 * (`at`, where they'd land) inside the table, the group keeping its layout. On the grid, the extra is whole squares,
 * so it stays lined up. Nothing to add, {0, 0}.
 */
export function keepGroupOnTable(at: { x: number; y: number }[], step?: number): { x: number; y: number } {
  if (!at.length) return { x: 0, y: 0 };
  const fix = (lo: number, hi: number, max: number) => {
    const by = lo < 0 ? -lo : hi > max ? max - hi : 0;
    if (!by || !step) return by;
    // Whole squares, rounded away from the edge, unless that would push its other side off.
    const n = Math.sign(by) * Math.ceil(Math.abs(by) / step) * step;
    return (by > 0 ? hi + n <= max : lo + n >= 0) ? n : by;
  };
  const xs = at.map((p) => p.x);
  const ys = at.map((p) => p.y);
  return { x: fix(Math.min(...xs), Math.max(...xs), TABLE_W), y: fix(Math.min(...ys), Math.max(...ys), TABLE_H) };
}

/** How far the camera can zoom out and in. */
export const MIN_ZOOM = 0.12;
export const MAX_ZOOM = 4;

/** A rectangle of the table, in table units. */
export interface Area {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * The camera upright, zoomed to fit the given screen area: looking at the middle of the table, or, given a part of
 * it to look at, fitting that in, across the middle and from the top.
 */
export function startCamera(view: { w: number; h: number }, focus?: Area): Camera {
  if (focus) {
    const k = Math.min(view.w / focus.w, view.h / focus.h, MAX_ZOOM);
    return { a: k, b: 0, tx: view.w / 2 - k * (focus.x + focus.w / 2), ty: -k * focus.y };
  }
  const k = Math.min(view.w / (TABLE_W * 0.45), view.h / (TABLE_H * 0.45), 1);
  return { a: k, b: 0, tx: view.w / 2 - (k * TABLE_W) / 2, ty: view.h / 2 - (k * TABLE_H) / 2 };
}

/**
 * The camera moved by fingers: where two fingers started on screen (`from`) and where they are now (`to`), the
 * table under them stays under them, so they slide, zoom and turn it together (or, not `turns`, only slide and zoom
 * it). One finger just slides it. Zooming stops at the limits (about the fingers' middle).
 */
export function moveCamera(start: Camera, from: { x: number; y: number }[], to: { x: number; y: number }[], turns = true): Camera {
  if (from.length === 1 || to.length === 1) {
    return { ...start, tx: start.tx + to[0].x - from[0].x, ty: start.ty + to[0].y - from[0].y };
  }
  // The turn and zoom from one pair to the other, as a complex number z = (to₂ − to₁) / (from₂ − from₁).
  const px = from[1].x - from[0].x;
  const py = from[1].y - from[0].y;
  const qx = to[1].x - to[0].x;
  const qy = to[1].y - to[0].y;
  const d = px * px + py * py || 1;
  let zr = (qx * px + qy * py) / d;
  let zi = (qy * px - qx * py) / d;
  // Not turning: just the zoom (how much further apart the fingers are).
  if (!turns) {
    zr = Math.hypot(zr, zi);
    zi = 0;
  }
  // Kept within the zoom limits.
  const zoom = cameraZoom(start) * Math.hypot(zr, zi);
  const limited = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
  if (zoom > 0 && limited !== zoom) {
    zr *= limited / zoom;
    zi *= limited / zoom;
  }
  // Each screen point s moves to z·(s − fromMid) + toMid: the fingers' middle follows them.
  const fm = { x: (from[0].x + from[1].x) / 2, y: (from[0].y + from[1].y) / 2 };
  const tm = { x: (to[0].x + to[1].x) / 2, y: (to[0].y + to[1].y) / 2 };
  const sx = start.tx - fm.x;
  const sy = start.ty - fm.y;
  return {
    a: zr * start.a - zi * start.b,
    b: zr * start.b + zi * start.a,
    tx: zr * sx - zi * sy + tm.x,
    ty: zr * sy + zi * sx + tm.y,
  };
}

/** The steps the camera's turn snaps to, and how close it must come to one to snap. */
export const CAMERA_SNAP_STEP = 90;
export const CAMERA_SNAP_RANGE = 5;

/**
 * The camera turned onto the nearest quarter turn if it's within a few degrees of one (upright, sideways, upside
 * down), turning about a screen point (the fingers' middle) so the table there doesn't move. Otherwise as it is.
 */
export function snapCamera(c: Camera, about: { x: number; y: number }, step = CAMERA_SNAP_STEP, range = CAMERA_SNAP_RANGE): Camera {
  const angle = cameraAngle(c);
  const target = Math.round(angle / step) * step;
  const delta = target - angle;
  if (Math.abs(delta) > range || Math.abs(delta) < 1e-9) return c;
  const r = (delta * Math.PI) / 180;
  const cos = Math.cos(r);
  const sin = Math.sin(r);
  const dx = c.tx - about.x;
  const dy = c.ty - about.y;
  return {
    a: c.a * cos - c.b * sin,
    b: c.a * sin + c.b * cos,
    tx: about.x + dx * cos - dy * sin,
    ty: about.y + dx * sin + dy * cos,
  };
}

/** Whether the camera sits exactly on a quarter turn. */
export const cameraSquare = (c: Camera) => {
  const a = cameraAngle(c);
  return Math.abs(a - Math.round(a / CAMERA_SNAP_STEP) * CAMERA_SNAP_STEP) < 1e-6;
};

/** The angle (degrees) of the line from one finger to another, for twisting a card. */
export const fingerAngle = (p: { x: number; y: number }, q: { x: number; y: number }) =>
  (Math.atan2(q.y - p.y, q.x - p.x) * 180) / Math.PI;

// ---- The grid ----

/** The grid's spacing, in table units (about 25 mm of real card). */
export const GRID_STEP = 40;
/** The grid sizes a table can have: its spacing, in table units. */
export const GRID_SIZES = { small: 20, medium: GRID_STEP, large: 60 } as const;
/** A table's grid spacing. */
export const gridStepOf = (t: Pick<SandboxTable, 'gridStep'>) => t.gridStep ?? GRID_STEP;
/** How close a dropped card must come to a stack to join it, with a grid this size (see GRID_STACK_REACH). */
export const gridStackReach = (step: number) => (step * GRID_STACK_REACH) / GRID_STEP;

/**
 * A card put down with snapping on: its middle on the nearest snap point, which is either a crossing of the grid's
 * lines or the middle of one of its squares (halfway between crossings, diagonally); never halfway along a line.
 * Its turn is its own. Cards are free to overlap.
 */
export function snapToGrid(at: { x: number; y: number; angle: number }, step = GRID_STEP) {
  const crossing = { x: Math.round(at.x / step) * step, y: Math.round(at.y / step) * step };
  const middle = { x: (Math.floor(at.x / step) + 0.5) * step, y: (Math.floor(at.y / step) + 0.5) * step };
  const nearer = Math.hypot(at.x - crossing.x, at.y - crossing.y) <= Math.hypot(at.x - middle.x, at.y - middle.y) ? crossing : middle;
  return { ...nearer, angle: at.angle };
}
// ---- Finding cards ----

/** A card's size on the table: `CARD_W` wide, as tall as its deck's shape makes it. */
export type CardSize = (deckId: string) => { w: number; h: number };

// ---- Scale: anything on the table drawn bigger or smaller ----

/** How small and how big anything on the table can be made, against its own size. */
export const SCALE_MIN = 0.1;
export const SCALE_MAX = 10;
export const clampScale = (k: number) => Math.min(SCALE_MAX, Math.max(SCALE_MIN, k));
/** A scale as kept: none for its own size (or near enough), and rounded so it doesn't drift. */
const keptScale = (k: number) => (Math.abs(k - 1) < 0.005 ? undefined : Math.round(clampScale(k) * 1e6) / 1e6);

/** A card's size on the table: its deck's, at its own scale. Its deck's very size (the same object) at its own. */
export function cardSizeOf(c: SandboxCard, size: CardSize): { w: number; h: number } {
  const base = size(c.deckId);
  const k = c.scale ?? 1;
  return k === 1 ? base : { w: base.w * k, h: base.h * k };
}

/** The most room round text's words (its padding), in table units. */
export const TEXT_PAD_MAX = 40;

/** Text's room round its words, kept to what's allowed. */
export const textPad = (p: Pick<TablePiece, 'pad'>) => Math.min(TEXT_PAD_MAX, Math.max(0, p.pad ?? 0));

/**
 * Text's own size (before its scale): its words' (in a box, as tall as they were laid out as they were typed, if
 * they were: see TablePiece.h), with its padding all round.
 */
function textRoom(p: TablePiece): { w: number; h: number } {
  const words = p.w && p.h ? { w: Math.max(TEXT_BOX_MIN, p.w), h: p.h } : textSize(p.label ?? '', p.w);
  const pad = textPad(p);
  return { w: words.w + 2 * pad, h: words.h + 2 * pad };
}

/** A piece's size on the table, at its scale. */
export function pieceSizeOf(p: TablePiece): { w: number; h: number } {
  const base =
    p.kind === 'text'
      ? textRoom(p)
      : onCloth(p)
        ? { w: p.w ?? PIECE_SIZE[p.kind].w, h: p.h ?? PIECE_SIZE[p.kind].h }
        : p.kind === 'track'
          ? trackSize(p.spaces ?? 10, p.vertical)
          : p.kind === 'art'
            ? { w: p.w ?? PIECE_SIZE.art.w, h: p.h ?? PIECE_SIZE.art.h }
            : p.kind === 'score'
              ? scoreSize(p.names?.length ?? SCORE_PLAYERS, scoreRowsOf(p))
              : p.kind === 'counter'
                ? counterSize(p.value)
                : PIECE_SIZE[p.kind];
  const k = p.scale ?? 1;
  return k === 1 ? base : { w: base.w * k, h: base.h * k };
}

/** How wide a card is drawn on the table, to within a tenth of a unit (what counts as the same size). */
const drawnWidth = (c: SandboxCard, size: CardSize) => Math.round(cardSizeOf(c, size).w * 10) / 10;

/**
 * Every card in a stack the size of its bottom card (the one the stack started as): a card put onto a stack of
 * another size is scaled to it. Stacks already that way, and the table if all are, are left as they were.
 */
export function matchStackSizes(t: SandboxTable, size: CardSize): SandboxTable {
  let changed = false;
  const stacks = t.stacks.map((s) => {
    const w = drawnWidth(s.cards[0], size);
    if (s.cards.every((c) => drawnWidth(c, size) === w)) return s;
    changed = true;
    const want = cardSizeOf(s.cards[0], size).w;
    return { ...s, cards: s.cards.map((c) => ({ ...c, scale: keptScale(want / size(c.deckId).w) })) };
  });
  return changed ? { ...t, stacks } : t;
}

/** The scale stacks and pieces are drawn at now: the first one's (its bottom card's, for a stack). */
export function scaleOf(t: SandboxTable, stackIds: string[], pieceIds: string[]): number {
  const s = t.stacks.find((x) => stackIds.includes(x.id));
  if (s) return s.cards[0].scale ?? 1;
  return t.pieces?.find((p) => pieceIds.includes(p.id))?.scale ?? 1;
}

/**
 * Stacks and pieces drawn at a scale of their own size (each card of a stack its bottom card's, so they stay one
 * size), within SCALE_MIN and SCALE_MAX. 1 puts them back to their own sizes. A group (see groupItems) scales as one
 * thing, about its middle: each in it as much bigger or smaller as the first picked out is (see scaleOf), and as
 * much nearer or further from the middle, so it keeps its layout.
 */
export function scaleItems(t: SandboxTable, stackIds: string[], pieceIds: string[], k: number, size: CardSize): SandboxTable {
  const scale = keptScale(k);
  const ratio = (scale ?? 1) / scaleOf(t, stackIds, pieceIds);
  // Each grouped one: its own scale times `ratio`, and moved as far from its group's middle times `ratio` (a locked
  // group too: its middle stays where it is).
  const inGroup = new Map<string, { x: number; y: number }>();
  for (const { box, stackIds: s, pieceIds: p } of groupBoxes(t, stackIds, pieceIds, size)) {
    for (const id of [...s, ...p]) inGroup.set(id, { x: box.x + box.w / 2, y: box.y + box.h / 2 });
  }
  const placed = <T extends { id: string; x: number; y: number }>(item: T) => {
    const mid = inGroup.get(item.id)!;
    return { ...item, x: Math.round(mid.x + (item.x - mid.x) * ratio), y: Math.round(mid.y + (item.y - mid.y) * ratio) };
  };
  const stacks = t.stacks.map((s) => {
    if (!stackIds.includes(s.id)) return s;
    const own = inGroup.has(s.id) ? keptScale((s.cards[0].scale ?? 1) * ratio) : scale;
    const scaled = { ...s, cards: s.cards.map((c, i) => (i ? c : { ...c, scale: own })) };
    return inGroup.has(s.id) ? placed(scaled) : scaled;
  });
  const pieces = t.pieces?.map((p) => {
    if (!pieceIds.includes(p.id)) return p;
    if (!inGroup.has(p.id)) return { ...p, scale };
    return placed({ ...p, scale: keptScale((p.scale ?? 1) * ratio) });
  });
  return matchStackSizes({ ...t, stacks, ...(pieces ? { pieces } : {}) }, size);
}

/** Where a table point is relative to a stack: in its own (turned) frame, from its middle. */
function inStack(s: SandboxStack, x: number, y: number) {
  const r = (-s.angle * Math.PI) / 180;
  const dx = x - s.x;
  const dy = y - s.y;
  return { x: dx * Math.cos(r) - dy * Math.sin(r), y: dx * Math.sin(r) + dy * Math.cos(r) };
}

/** The part of a stack's top-right corner, inside the card, that picks up the whole stack (as its count is there). */
const BADGE_REACH = 0.4;
/** Where a stack's count badge sits, from the card's top-right corner (it hangs a little off the card). */
const BADGE_OFFSET = 5;

/**
 * The topmost stack under a table point, if any, and whether the point is on its count (top-right corner of a
 * stack of two or more), which takes the whole stack rather than its top card. The count reaches `badgeReach`
 * table units round its badge, off the card's edge too, so it's easy to grab at any zoom.
 */
export function stackAt(
  t: SandboxTable,
  x: number,
  y: number,
  size: CardSize,
  badgeReach = 0,
): { stack: SandboxStack; whole: boolean } | null {
  for (let i = t.stacks.length - 1; i >= 0; i--) {
    const s = t.stacks[i];
    const top = s.cards[s.cards.length - 1];
    const { w, h } = cardSizeOf(top, size);
    const p = inStack(s, x, y);
    const several = s.cards.length > 1;
    if (several && Math.hypot(p.x - (w / 2 - BADGE_OFFSET), p.y - (-h / 2 + BADGE_OFFSET)) <= badgeReach) return { stack: s, whole: true };
    if (Math.abs(p.x) > w / 2 || Math.abs(p.y) > h / 2) continue;
    const whole = several && p.x > w / 2 - w * BADGE_REACH && p.y < -h / 2 + h * BADGE_REACH;
    return { stack: s, whole };
  }
  return null;
}
// ---- Pieces: counters and dice ----

/** The dice a die can be: how many faces. */
export const DIE_SIDES = [4, 6, 8, 10, 12, 20, 100] as const;

/** A piece's size on the table, in table units (a standard card is CARD_W wide). */
export const PIECE_SIZE: Record<PieceKind, { w: number; h: number }> = {
  counter: { w: 150, h: 60 },
  die: { w: 60, h: 60 },
  coin: { w: 58, h: 58 },
  // A text label's height (its width goes by its words: see textSize).
  text: { w: 0, h: 32 },
  marker: { w: 64, h: 64 },
  spinner: { w: 120, h: 120 },
  meeple: { w: 46, h: 50 },
  token: { w: 62, h: 62 },
  timer: { w: 100, h: 100 },
  // A new zone's size (each has its own: see TablePiece.w and h).
  zone: { w: 320, h: 220 },
  // A new card spot's: a standard card's, with a little room round it (it takes the size of the cards put in it).
  spot: { w: CARD_W + 2 * 8, h: Math.round((CARD_W * 88.9) / 63.5) + 2 * 8 },
  bag: { w: 84, h: 96 },
  // A track's height (its width goes by its spaces: see trackSize).
  track: { w: 0, h: 56 },
  // Custom art's room on its longest side (each has its own shape: see TablePiece.w and h).
  art: { w: 120, h: 120 },
  // A score pad's height (its width goes by its players: see scoreSize).
  score: { w: 0, h: 0 },
};

// ---- Score pads ----

/** A new score pad's players, and the most it can have. */
export const SCORE_PLAYERS = 2;
export const SCORE_MAX_PLAYERS = 6;
/**
 * Each player's column; the room round the pad; and, top to bottom, its names' row, each row of points, its totals'
 * row, and the row of + buttons that add points.
 */
export const SCORE_COLUMN = 80;
export const SCORE_PAD = 8;
export const SCORE_HEAD = 32;
export const SCORE_ROW = 24;
export const SCORE_TOTAL = 34;
export const SCORE_ADD = 34;
/** How many rows of points a new pad shows (older ones scroll), and the fewest and most it can be made to. */
export const SCORE_ROWS = 6;
export const SCORE_ROWS_MIN = 2;
export const SCORE_ROWS_MAX = 30;

/** A score pad's size, for this many players and rows of points. */
export const scoreSize = (players: number, rows = SCORE_ROWS) => ({
  w: players * SCORE_COLUMN + 2 * SCORE_PAD,
  h: SCORE_HEAD + rows * SCORE_ROW + SCORE_TOTAL + SCORE_ADD + 2 * SCORE_PAD,
});

/** How many rows of points a score pad shows. */
export const scoreRowsOf = (p: Pick<TablePiece, 'rows'>) => Math.min(SCORE_ROWS_MAX, Math.max(SCORE_ROWS_MIN, p.rows ?? SCORE_ROWS));

/**
 * Which rows of points a score pad shows: one row a round (each player's first points on the first row, and so
 * on), the latest ones unless it's scrolled back. `start` is the first row showing; `most`, how far back it can go.
 */
export function scoreWindow(p: Pick<TablePiece, 'names' | 'scores' | 'rows' | 'scroll'>): { start: number; rows: number; most: number; scroll: number } {
  const rows = scoreRowsOf(p);
  const longest = Math.max(0, ...scoreNames(p).map((_, i) => (p.scores ?? []).filter((s) => s.player === i).length));
  const most = Math.max(0, longest - rows);
  const scroll = Math.min(most, Math.max(0, Math.round(p.scroll ?? 0)));
  return { start: most - scroll, rows, most, scroll };
}

/**
 * A score pad made taller or shorter from its bottom edge (its top staying put), to the most rows of points that
 * fit in `h` (its own height, before its scale).
 */
export function resizeScore(p: TablePiece, h: number): Pick<TablePiece, 'rows' | 'y' | 'scroll'> {
  const k = p.scale ?? 1;
  const players = scoreNames(p).length;
  const rows = Math.min(SCORE_ROWS_MAX, Math.max(SCORE_ROWS_MIN, Math.round((h - scoreSize(players, 0).h) / SCORE_ROW)));
  const top = p.y - pieceSizeOf(p).h / 2;
  return { rows, y: Math.round(top + (scoreSize(players, rows).h * k) / 2), scroll: 0 };
}

/** A score pad's players' names: its own, or Player 1, Player 2… */
export const scoreNames = (p: Pick<TablePiece, 'names'>) => p.names ?? Array.from({ length: SCORE_PLAYERS }, (_, i) => `Player ${i + 1}`);

/** Each player's points, in the order they were written down, and their totals. */
export function scoreColumns(p: Pick<TablePiece, 'names' | 'scores'>): { points: number[]; total: number }[] {
  return scoreNames(p).map((_, i) => {
    const points = (p.scores ?? []).filter((s) => s.player === i).map((s) => s.points);
    return { points, total: points.reduce((sum, n) => sum + n, 0) };
  });
}

/** Points as a score pad writes them: a minus sign for those taken off. */
export const scoreText = (n: number) => (n < 0 ? `−${-n}` : String(n));

/** Where in a score pad's `scores` each of a player's points is, in the order they were written down. */
const playerScores = (p: Pick<TablePiece, 'scores'>, player: number) => (p.scores ?? []).flatMap((s, i) => (s.player === player ? [i] : []));

/** What part of a score pad a point is on: a player's name, their rows of points, their total, or their + button. */
export type ScoreArea = 'name' | 'rows' | 'total' | 'add';

/**
 * Where a table point on a score pad is: which player's column, which part of it, and which of their points it's
 * on, if any (where it is in the pad's `scores`).
 */
export function scoreSpotAt(p: TablePiece, x: number, y: number): { player: number; area: ScoreArea; entry?: number } {
  const { w, h } = pieceSizeOf(p);
  const k = p.scale ?? 1;
  const players = scoreNames(p).length;
  const across = (x - (p.x - w / 2)) / k - SCORE_PAD;
  const down = (y - (p.y - h / 2)) / k - SCORE_PAD;
  const player = Math.min(players - 1, Math.max(0, Math.floor(across / SCORE_COLUMN)));
  const { start, rows } = scoreWindow(p);
  if (down < SCORE_HEAD) return { player, area: 'name' };
  if (down < SCORE_HEAD + rows * SCORE_ROW) {
    const entry = playerScores(p, player)[start + Math.floor((down - SCORE_HEAD) / SCORE_ROW)];
    return entry === undefined ? { player, area: 'rows' } : { player, area: 'rows', entry };
  }
  return { player, area: down < SCORE_HEAD + rows * SCORE_ROW + SCORE_TOTAL ? 'total' : 'add' };
}

/** A score pad with points written down for a player (and scrolled to the latest, to show them). */
export const addScore = (t: SandboxTable, id: string, player: number, points: number): SandboxTable => {
  const p = t.pieces?.find((q) => q.id === id);
  return p ? setPiece(t, id, { scores: [...(p.scores ?? []), { player, points }], scroll: undefined }) : t;
};

/** A score pad with the points written down at `entry` (in its `scores`) changed, or (null) crossed off. */
export function setScore(t: SandboxTable, id: string, entry: number, points: number | null): SandboxTable {
  const p = t.pieces?.find((q) => q.id === id);
  const scores = p?.scores ?? [];
  if (!p || entry < 0 || entry >= scores.length) return t;
  return setPiece(t, id, {
    scores: points === null ? scores.filter((_, i) => i !== entry) : scores.map((s, i) => (i === entry ? { ...s, points } : s)),
  });
}

/** A score pad with this many players: new ones named in turn, and the points of any let go crossed off. */
export function setScorePlayers(t: SandboxTable, id: string, players: number): SandboxTable {
  const p = t.pieces?.find((q) => q.id === id);
  if (!p) return t;
  const n = Math.min(SCORE_MAX_PLAYERS, Math.max(1, Math.round(players)));
  const names = scoreNames(p);
  return setPiece(t, id, {
    names: Array.from({ length: n }, (_, i) => names[i] ?? `Player ${i + 1}`),
    scores: (p.scores ?? []).filter((s) => s.player < n),
  });
}

/** The most custom art a table can have (each is a picture to draw). */
export const ART_MAX = 40;

/** How long new custom art's longest side is: five of a playing card's (it's most often a board or a mat). */
export const ART_NEW_SIDE = 700;
/** Custom art's own size on the table, from its picture's shape, `side` long on its longest side. */
export function artSize(width: number, height: number, side = ART_NEW_SIDE) {
  return width >= height ? { w: side, h: Math.max(20, Math.round((side * height) / width)) } : { w: Math.max(20, Math.round((side * width) / height)), h: side };
}

/** How wide each of a track's spaces is, the room at its ends, and how many it can have. */
export const TRACK_SPACE = 44;
const TRACK_END = 8;
export const TRACK_MAX = 50;
export const trackSize = (spaces: number, vertical = false) => {
  const long = spaces * TRACK_SPACE + TRACK_END * 2;
  return vertical ? { w: PIECE_SIZE.track.h, h: long } : { w: long, h: PIECE_SIZE.track.h };
};

/** The smallest a zone can be made, on each side. */
export const ZONE_MIN = 40;

/** A text label's lettering size (table units), and roughly how wide a letter is against it (for zones' names). */
export const TEXT_SIZE = 24;
const TEXT_LETTER = 0.56;
/** The widest text without a box gets (it never wraps: a longer line runs past its edge). */
const TEXT_MAX_W = 2400;
/** Each line of text's height, and the room above and below them all (one line is PIECE_SIZE.text.h tall). */
export const TEXT_LINE = 28;
const TEXT_PAD_Y = (32 - TEXT_LINE) / 2;
/** The room at either side of text's words, and the narrowest a box of text can be made. */
const TEXT_PAD_X = 6;
export const TEXT_BOX_MIN = 60;
/** How wide a character is against the lettering's size, near enough, in the bold the labels are written in. */
function letterWidth(c: string): number {
  if (' ilIj.,:;\'!|'.includes(c)) return 0.29;
  if ('frt()[]-"/'.includes(c)) return 0.41;
  if ('mM'.includes(c)) return 0.88;
  if (c === 'w') return 0.82;
  if (c === 'W') return 1;
  if (c >= 'a' && c <= 'z') return 0.58;
  if (c >= '0' && c <= '9') return 0.64;
  // (Joiners in an emoji take no room; emoji and the like, and Asian writing, are about square.)
  const code = c.codePointAt(0)!;
  if (code === 0x200d || code === 0xfe0f) return 0;
  return code >= 0x2e80 ? 1.15 : 0.7;
}
/** How wide words are written, in table units, near enough. */
const wordsWidth = (s: string) => [...s].reduce((sum, c) => sum + letterWidth(c), 0) * TEXT_SIZE;

/**
 * Text's lines: as typed (a new line wherever one was), and in a box `box` wide, each also wrapped onto the next
 * line where it would run past the box's edge (between words; a word too long for a line of its own, between its
 * letters). Without a box, nothing wraps.
 */
export function textLines(label: string, box?: number): string[] {
  const typed = label.split('\n');
  if (!box) return typed;
  const room = Math.max(1, box - 2 * TEXT_PAD_X);
  return typed.flatMap((line) => {
    const out: string[] = [];
    let now = '';
    for (const word of line.split(/(?<= )/)) {
      if (!now || wordsWidth((now + word).trimEnd()) <= room) {
        now += word;
        continue;
      }
      out.push(now.trimEnd());
      now = word;
    }
    // A word wider than the box on its own: broken up, as much as fits on each line.
    const broken = (s: string): string[] => {
      if (wordsWidth(s.trimEnd()) <= room || [...s].length <= 1) return [s];
      let cut = '';
      for (const c of s) {
        if (cut && wordsWidth(cut + c) > room) break;
        cut += c;
      }
      return [cut, ...broken(s.slice(cut.length))];
    };
    return [...out, now].flatMap(broken).map((l) => l.trimEnd());
  });
}

/**
 * How much room text takes: its lines (see textLines) one under another, with a little room round them; as wide as
 * its longest line, or in a box, the box's width.
 */
export function textSize(label: string, box?: number) {
  const lines = textLines(label, box);
  const h = TEXT_PAD_Y * 2 + lines.length * TEXT_LINE;
  if (box) return { w: Math.max(TEXT_BOX_MIN, box), h };
  return { w: Math.min(TEXT_MAX_W, Math.max(40, Math.round(Math.max(...lines.map(wordsWidth)) + 2 * TEXT_PAD_X))), h };
}

/** How far into a counter, from each end, its − and + reach (the middle, its number, is neither). */
export const COUNTER_BUTTON = 50;
/** How many characters of a counter's number fit at its usual width, and how much wider it gets for each one more. */
const COUNTER_FITS = 2;
const COUNTER_PER_CHAR = 18;

/** A counter's size: its usual width, wider for a number longer than fits (a minus sign counts), so it isn't squeezed. */
export function counterSize(value: number): { w: number; h: number } {
  const extra = Math.max(0, String(value).length - COUNTER_FITS);
  return { w: PIECE_SIZE.counter.w + extra * COUNTER_PER_CHAR, h: PIECE_SIZE.counter.h };
}

/** The part of a piece a point is on: a counter's − or +, or anywhere else on it. */
export type PiecePart = 'minus' | 'plus' | 'body';

/** Whether a table point is on a piece (within its size, at its scale). */
const onPiece = (p: TablePiece, x: number, y: number) => {
  const { w, h } = pieceSizeOf(p);
  const q = inPiece(p, x, y);
  return Math.abs(q.x) <= w / 2 && Math.abs(q.y) <= h / 2;
};

/** Where a table point is relative to a piece: in its own (turned) frame, from its middle. */
function inPiece(p: TablePiece, x: number, y: number) {
  const r = (-(p.angle ?? 0) * Math.PI) / 180;
  const dx = x - p.x;
  const dy = y - p.y;
  return { x: dx * Math.cos(r) - dy * Math.sin(r), y: dx * Math.sin(r) + dy * Math.cos(r) };
}

/**
 * The topmost zone or card spot under a table point, if any (or, `unlockedOnly`, the topmost not locked: a locked
 * one lets touches through to what's under it). Card spots first: they're small, and often lie in a zone.
 */
export function zoneAt(t: SandboxTable, x: number, y: number, unlockedOnly = false): TablePiece | null {
  const marked = (t.pieces ?? []).filter((p) => onCloth(p) && !(unlockedOnly && p.locked));
  const order = [...marked.filter((p) => p.kind === 'zone'), ...marked.filter((p) => p.kind === 'spot')];
  for (let i = order.length - 1; i >= 0; i--) if (onPiece(order[i], x, y)) return order[i];
  return null;
}

/** The card spot a table point is in, if any (the topmost). */
export function spotAt(t: SandboxTable, x: number, y: number): TablePiece | null {
  const spots = (t.pieces ?? []).filter((p) => p.kind === 'spot');
  for (let i = spots.length - 1; i >= 0; i--) if (onPiece(spots[i], x, y)) return spots[i];
  return null;
}

/** A card spot's room round the card it holds, and the room between cards a zone lines up (and round them). */
const SPOT_ROOM = 8;
const ZONE_GAP = 12;

/** Where a card spot (or a zone lining up cards) puts a stack: its middle, upright; and the stack it joins there, if any. */
export interface Settled {
  at: { x: number; y: number; angle: number };
  onto?: SandboxStack;
}

/**
 * Where a card `card` big lands in a zone that lines up cards, let go at a table point (none if it isn't in one):
 * the free place nearest it, in rows of that card's size across the zone (centered in it, a little room between).
 * Every place taken: onto the stack in the nearest one. `t` is the table without the cards being put down.
 */
export function zoneCellAt(t: SandboxTable, x: number, y: number, card: { w: number; h: number }): Settled | null {
  const zones = (t.pieces ?? []).filter((p) => p.kind === 'zone' && p.grid);
  let zone: TablePiece | null = null;
  for (let i = zones.length - 1; i >= 0 && !zone; i--) if (onPiece(zones[i], x, y)) zone = zones[i];
  if (!zone) return null;
  const { w, h } = pieceSizeOf(zone);
  const stepX = card.w + ZONE_GAP;
  const stepY = card.h + ZONE_GAP;
  const cols = Math.max(1, Math.floor((w - ZONE_GAP) / stepX));
  const rows = Math.max(1, Math.floor((h - ZONE_GAP) / stepY));
  const left = zone.x - ((cols - 1) * stepX) / 2;
  const top = zone.y - ((rows - 1) * stepY) / 2;
  const cells = Array.from({ length: cols * rows }, (_, i) => ({ x: Math.round(left + (i % cols) * stepX), y: Math.round(top + Math.floor(i / cols) * stepY) }));
  const there = (c: { x: number; y: number }) => {
    for (let i = t.stacks.length - 1; i >= 0; i--) if (Math.hypot(t.stacks[i].x - c.x, t.stacks[i].y - c.y) < 2) return t.stacks[i];
    return undefined;
  };
  const near = (c: { x: number; y: number }) => Math.hypot(c.x - x, c.y - y);
  const byNear = [...cells].sort((a, b) => near(a) - near(b));
  const free = byNear.find((c) => !there(c));
  if (free) return { at: { ...free, angle: 0 } };
  return { at: { ...byNear[0], angle: 0 }, onto: there(byNear[0]) };
}

/** How a card settles in a card spot: turned as the spot is (upright, for one that isn't). */
export const spotAngle = (spot: TablePiece) => normalizeAngle(spot.angle ?? 0);

/** Whether a stack lies in a card spot (its middle on the spot's). */
const inSpot = (s: { x: number; y: number }, spot: TablePiece) => Math.hypot(s.x - spot.x, s.y - spot.y) < 1;

/**
 * Stacks just moved (in order), each settled where it was let go: in a card spot, in its middle; in a zone that
 * lines up cards, in its nearest free place. The rest stay as they are.
 */
export function settleStacks(t: SandboxTable, ids: string[], size: CardSize): SandboxTable {
  let out = t;
  for (const id of ids) {
    const s = out.stacks.find((x) => x.id === id);
    if (!s || s.locked) continue;
    const spot = spotAt(out, s.x, s.y);
    const settled = spot
      ? { at: { x: spot.x, y: spot.y, angle: spotAngle(spot) } }
      : zoneCellAt({ ...out, stacks: out.stacks.filter((x) => x.id !== id) }, s.x, s.y, cardSizeOf(s.cards[s.cards.length - 1], size));
    if (settled) out = updateStack(out, id, (x) => ({ ...x, x: settled.at.x, y: settled.at.y, angle: settled.at.angle }));
  }
  return out;
}

/**
 * Card spots holding cards, each the size of the top card of the stack in it (with a little room round), so it
 * takes the size of whatever's put in it. Left as it is, if every one already is.
 */
export function fitSpots(t: SandboxTable, size: CardSize): SandboxTable {
  let out = t;
  for (const spot of (t.pieces ?? []).filter((p) => p.kind === 'spot')) {
    let held: SandboxStack | undefined;
    for (let i = t.stacks.length - 1; i >= 0 && !held; i--) if (inSpot(t.stacks[i], spot)) held = t.stacks[i];
    if (!held) continue;
    const card = cardSizeOf(held.cards[held.cards.length - 1], size);
    // A card turned a quarter of the way round (from the spot) lies the other way across.
    const sideways = Math.abs(Math.abs(normalizeAngle(held.angle - (spot.angle ?? 0))) - 90) < 45;
    const k = spot.scale ?? 1;
    const w = Math.round(((sideways ? card.h : card.w) + 2 * SPOT_ROOM) / k);
    const h = Math.round(((sideways ? card.w : card.h) + 2 * SPOT_ROOM) / k);
    if (w !== spot.w || h !== spot.h) out = setPiece(out, spot.id, { w, h });
  }
  return out;
}

/** How tall a zone's or card spot's name is (its lettering, and the room by it), before its scale. */
export const LABEL_SIZE = 18;
const LABEL_H = 28;

/** Where a zone's or card spot's name sits along its edge: its own, or the left (a zone's) or middle (a spot's). */
export const labelAlignOf = (p: Pick<TablePiece, 'kind' | 'labelAlign'>): LabelAlign => p.labelAlign ?? (p.kind === 'spot' || p.kind === 'text' ? 'center' : 'left');

/**
 * The zone or card spot whose name is at a table point (just outside it, over or under it), if any: a place to hold
 * it by when it's full of cards. Caught within `reach` of the name, too.
 */
export function labelAt(t: SandboxTable, x: number, y: number, reach = 0): TablePiece | null {
  // (Not one whose name is hidden.)
  const marked = (t.pieces ?? []).filter((p) => onCloth(p) && p.label && !p.hideLabel);
  for (let i = marked.length - 1; i >= 0; i--) {
    const p = marked[i];
    const k = p.scale ?? 1;
    const { w, h } = pieceSizeOf(p);
    // Its words' width (roughly, as text labels are measured), no wider than it is.
    const words = Math.min(w - 12 * k, (p.label!.length * LABEL_SIZE * TEXT_LETTER + 8) * k);
    const align = labelAlignOf(p);
    const from = align === 'left' ? p.x - w / 2 + 6 * k : align === 'right' ? p.x + w / 2 - 6 * k - words : p.x - words / 2;
    const top = p.labelBelow ? p.y + h / 2 : p.y - h / 2 - LABEL_H * k;
    if (x >= from - reach && x <= from + words + reach && y >= top - reach && y <= top + LABEL_H * k + reach) return p;
  }
  return null;
}

/**
 * A table as saved by an older version, brought up to date: a zone cards snapped into (as card spots once were) is
 * a card spot. The same table if there's nothing to change.
 */
export function upgradeTable(t: SandboxTable): SandboxTable {
  if (!t.pieces?.some((p) => p.kind === 'zone' && (p as { snap?: boolean }).snap)) return t;
  return {
    ...t,
    pieces: t.pieces.map((p) => {
      if (p.kind !== 'zone' || !(p as { snap?: boolean }).snap) return p;
      const { snap: _snap, ...rest } = p as TablePiece & { snap?: boolean };
      return { ...rest, kind: 'spot' as const };
    }),
  };
}

/** The topmost of these pieces whose bottom-right corner (its grip, for resizing it) is within `reach` of a table point. */
function gripAmong(pieces: TablePiece[], x: number, y: number, reach: number): TablePiece | null {
  for (let i = pieces.length - 1; i >= 0; i--) {
    const { w, h } = pieceSizeOf(pieces[i]);
    if (Math.hypot(x - (pieces[i].x + w / 2), y - (pieces[i].y + h / 2)) <= reach) return pieces[i];
  }
  return null;
}

/** An unlocked zone whose bottom-right corner (its grip, for resizing it) is within `reach` of a table point. */
export const zoneGripAt = (t: SandboxTable, x: number, y: number, reach: number) =>
  gripAmong((t.pieces ?? []).filter((p) => p.kind === 'zone' && !p.locked), x, y, reach);

/** An unlocked score pad whose bottom-right corner (its grip, for making it taller or shorter) is within `reach`. */
export const scoreGripAt = (t: SandboxTable, x: number, y: number, reach: number) =>
  gripAmong((t.pieces ?? []).filter((p) => p.kind === 'score' && !p.locked), x, y, reach);

/**
 * A zone resized from its bottom-right corner (its top-left corner staying put), to a new own size (before its
 * scale), no smaller than ZONE_MIN.
 */
export function resizeZone(p: TablePiece, w: number, h: number): Pick<TablePiece, 'x' | 'y' | 'w' | 'h'> {
  const k = p.scale ?? 1;
  const was = pieceSizeOf(p);
  const nw = Math.max(ZONE_MIN, Math.round(w));
  const nh = Math.max(ZONE_MIN, Math.round(h));
  const left = p.x - was.w / 2;
  const top = p.y - was.h / 2;
  return { w: nw, h: nh, x: Math.round(left + (nw * k) / 2), y: Math.round(top + (nh * k) / 2) };
}

/** The room a zone fitted to what's in it leaves round it (table units). */
const ZONE_FIT_ROOM = 12;

/**
 * A zone fitted to what's in it: every stack and piece whose middle lies in it (not text, which labels it, nor
 * other zones), with a little room round them (its scale kept). The table as it was if there's nothing in it.
 */
export function fitZone(t: SandboxTable, zoneId: string, size: CardSize): SandboxTable {
  const zone = t.pieces?.find((p) => p.id === zoneId && p.kind === 'zone');
  if (!zone) return t;
  const stacks = t.stacks.filter((s) => onPiece(zone, s.x, s.y));
  const inside = (t.pieces ?? []).filter((p) => !onCloth(p) && p.kind !== 'text' && onPiece(zone, p.x, p.y));
  const corners = [
    ...stacks.flatMap((s) => stackCorners(s, size)),
    ...inside.flatMap((p) => {
      const { w, h } = pieceSizeOf(p);
      const r = ((p.angle ?? 0) * Math.PI) / 180;
      return [
        [-w / 2, -h / 2],
        [w / 2, -h / 2],
        [w / 2, h / 2],
        [-w / 2, h / 2],
      ].map(([x, y]) => ({ x: p.x + x * Math.cos(r) - y * Math.sin(r), y: p.y + x * Math.sin(r) + y * Math.cos(r) }));
    }),
  ];
  if (!corners.length) return t;
  const left = Math.min(...corners.map((c) => c.x)) - ZONE_FIT_ROOM;
  const right = Math.max(...corners.map((c) => c.x)) + ZONE_FIT_ROOM;
  const top = Math.min(...corners.map((c) => c.y)) - ZONE_FIT_ROOM;
  const bottom = Math.max(...corners.map((c) => c.y)) + ZONE_FIT_ROOM;
  const k = zone.scale ?? 1;
  return setPiece(t, zoneId, {
    x: Math.round((left + right) / 2),
    y: Math.round((top + bottom) / 2),
    w: Math.max(ZONE_MIN, Math.round((right - left) / k)),
    h: Math.max(ZONE_MIN, Math.round((bottom - top) / k)),
  });
}

/**
 * Pieces in the order they're drawn (and so found, last first): as they lie, but the dice among them (each in a
 * die's place) by how far down and to the right they are. Dice are seen from a little above and to the left, their
 * sides running down and right, so where two overlap, the one further that way is in front.
 * Text labels lie under the pieces that are played with, however they were put down (a label's box takes touches all
 * over it, not just on its words: on top of dice, they couldn't be got at), and over score pads and tracks, which
 * they're written on.
 */
export function inDrawOrder(pieces: TablePiece[]): TablePiece[] {
  const dice = pieces.filter((p) => p.kind === 'die').sort((a, b) => a.x + a.y - (b.x + b.y));
  let next = 0;
  const level = (p: TablePiece) => (p.kind === 'score' || p.kind === 'track' ? 0 : p.kind === 'text' ? 1 : 2);
  return pieces.map((p) => (p.kind === 'die' ? dice[next++] : p)).sort((a, b) => level(a) - level(b));
}

/**
 * The topmost piece (not a zone: see zoneAt) under a table point, if any, and which part of it the point is on.
 * A small piece can be caught a little way off it too (`reach`: at least this far from its middle each way, in
 * table units), so it's easy to get a finger on; but only when nothing's right under the point. A standee is caught
 * by its figure too, which stands up as the table's seen (turned `turn` degrees, and tilted: see onStandee).
 */
export function pieceAt(t: SandboxTable, x: number, y: number, reach = 0, turn = 0): { piece: TablePiece; part: PiecePart } | null {
  const look = standeeLook(t.standeeTilt);
  // Custom art lies among the cards, under every other piece: looked for last.
  // (The rest in the order they're drawn: see inDrawOrder.)
  const all = inDrawOrder((t.pieces ?? []).filter((p) => !onCloth(p)));
  const pieces = [...all.filter((p) => p.kind === 'art'), ...all.filter((p) => p.kind !== 'art')];
  const find = (grow: number) => {
    for (let i = pieces.length - 1; i >= 0; i--) {
      const p = pieces[i];
      const { w, h } = pieceSizeOf(p);
      const { x: dx, y: dy } = inPiece(p, x, y);
      if (onStandee(p, x, y, turn, look)) return { piece: p, part: 'body' as PiecePart };
      if (Math.abs(dx) > Math.max(w / 2, grow) || Math.abs(dy) > Math.max(h / 2, grow)) continue;
      const button = COUNTER_BUTTON * (p.scale ?? 1);
      const part: PiecePart = p.kind !== 'counter' ? 'body' : dx < -w / 2 + button ? 'minus' : dx > w / 2 - button ? 'plus' : 'body';
      return { piece: p, part };
    }
    return null;
  };
  // Right on one first; then (art aside: it's big) small ones near.
  return find(0) ?? (reach > 0 ? find(reach) : null);
}

// ---- Standees: a token's picture standing up on it ----

/**
 * How a standee's figure is set on its base, in shares of the base's width, as it's seen (the figure always faces
 * whoever's looking): its height (none: as tall as fits STANDEE_BOX), where its feet are from the base's middle
 * (none: STANDEE_FEET down the middle), and its picture's width over its height (none: unknown, STANDEE_RATIO).
 */
export interface StandeeFigure {
  h?: number;
  x?: number;
  y?: number;
  ratio?: number;
}
/** The room a figure's fitted into to start with (shares of its base), and where its feet are, down from the middle. */
export const STANDEE_BOX = { w: 1.6, h: 2.1 };
export const STANDEE_FEET = 0.12;
/** A figure's picture's shape, when it isn't known. */
const STANDEE_RATIO = STANDEE_BOX.w / STANDEE_BOX.h;
/** The smallest and biggest a figure can be (its height, against its base). */
export const STANDEE_MIN_H = 0.5;
export const STANDEE_MAX_H = 5;

/**
 * Standees as their table's tilt (see SandboxTable.standeeTilt) shows them: how tall their bases are drawn (squashed
 * up and down the screen) and their figures, together, as if seen from higher or lower: toward -1, from low down,
 * the bases flatten as the figures stand taller; toward 1, from overhead, the bases round out as the figures shorten.
 * Each is at its full height at its own end (and both at about three quarters, untilted).
 */
export function standeeLook(tilt = 0): { base: number; figure: number } {
  const t = Math.max(-1, Math.min(1, Number.isFinite(tilt) ? tilt : 0));
  // Seen from 20° above the table (at -1) to 70° (at 1): a base is drawn as tall as the sine of that, a figure the
  // cosine, each against its tallest.
  const low = (20 * Math.PI) / 180;
  const high = (70 * Math.PI) / 180;
  const v = low + ((t + 1) / 2) * (high - low);
  const round = (n: number) => Math.round(n * 1000) / 1000;
  return { base: round(Math.sin(v) / Math.sin(high)), figure: round(Math.cos(v) / Math.cos(low)) };
}

/**
 * Where a standee's figure is, against its base (shares of the base's width, from its middle, as seen: x right, y
 * down): its feet, and the box it's drawn in. `ratio` is its picture's own shape, if known (it's drawn as it is).
 */
export function standeeFrame(figure: StandeeFigure | undefined, ratio = figure?.ratio ?? STANDEE_RATIO) {
  const r = ratio > 0 && Number.isFinite(ratio) ? ratio : STANDEE_RATIO;
  const h = figure?.h ?? Math.min(STANDEE_BOX.h, STANDEE_BOX.w / r);
  const w = h * r;
  const feet = { x: figure?.x ?? 0, y: figure?.y ?? STANDEE_FEET };
  return { feet, w, h, left: feet.x - w / 2, top: feet.y - h };
}

/**
 * Whether a table point is on a standing token's figure, with the table seen turned `turn` degrees (the figure
 * stands upright on screen, whichever way the table and the token are turned).
 */
export function onStandee(p: TablePiece, x: number, y: number, turn = 0, look = { base: 1, figure: 1 }): boolean {
  if (p.kind !== 'token' || !p.standing || !p.image) return false;
  const size = pieceSizeOf(p).w;
  const r = (turn * Math.PI) / 180;
  const dx = x - p.x;
  const dy = y - p.y;
  // As seen on screen, in shares of the base.
  const sx = (dx * Math.cos(r) - dy * Math.sin(r)) / size;
  const sy = (dx * Math.sin(r) + dy * Math.cos(r)) / size;
  const f = standeeFrame(p.figure);
  // (As it's seen: its feet where its squashed base puts them, its figure squashed from there.)
  const feet = f.feet.y * look.base;
  return sx >= f.left && sx <= f.left + f.w && sy >= feet - f.h * look.figure && sy <= feet;
}

/** A new piece at a table point: a counter at 0, or a d6 showing a 6 (or a die of `sides`, showing its highest). */
export function newPiece(kind: PieceKind, id: string, at: { x: number; y: number }, sides = 6, shape: PieceShape = 'meeple'): TablePiece {
  const spot = { x: Math.round(at.x), y: Math.round(at.y) };
  if (kind === 'die') return { id, kind, ...spot, value: sides, sides };
  if (kind === 'coin') return { id, kind, ...spot, value: 1 };
  if (kind === 'text') return { id, kind, ...spot, value: 0, label: 'Text' };
  if (kind === 'marker') return { id, kind, ...spot, value: 0, label: '1st' };
  if (kind === 'meeple') return { id, kind, ...spot, value: 0, shape };
  // A token's number is how many it stands for (shown when more than one); a timer's, its time in seconds.
  if (kind === 'token') return { id, kind, ...spot, value: 1 };
  if (kind === 'timer') return { id, kind, ...spot, value: 60 };
  // A zone lines up the cards put in it, unless that's turned off.
  if (kind === 'zone') return { id, kind, ...spot, value: 0, label: 'Zone', w: PIECE_SIZE.zone.w, h: PIECE_SIZE.zone.h, grid: true };
  if (kind === 'spot') return { id, kind, ...spot, value: 0, label: 'Card spot', look: 'dashed', w: PIECE_SIZE.spot.w, h: PIECE_SIZE.spot.h };
  if (kind === 'score') return { id, kind, ...spot, value: 0, names: scoreNames({}), scores: [] };
  if (kind === 'bag') return { id, kind, ...spot, value: 0, cards: [] };
  if (kind === 'track') return { id, kind, ...spot, value: 0, spaces: 10, first: 1 };
  if (kind === 'art') return { id, kind, ...spot, value: 0, w: PIECE_SIZE.art.w, h: PIECE_SIZE.art.h };
  return { id, kind, ...spot, value: 0 };
}

/** The pieces that are rolled (or flipped, or spun) by a tap: dice, coins and spinners. */
export const rollable = (p: TablePiece) => p.kind === 'die' || p.kind === 'coin' || p.kind === 'spinner';

/** Puts a piece on the table, on top of the others. */
export const addPiece = (t: SandboxTable, piece: TablePiece): SandboxTable => ({ ...t, pieces: [...(t.pieces ?? []), piece] });

/** Changes a piece (its place, number, faces or label). */
export const setPiece = (t: SandboxTable, id: string, changes: Partial<Omit<TablePiece, 'id' | 'kind'>>): SandboxTable => ({
  ...t,
  pieces: (t.pieces ?? []).map((p) => (p.id === id ? { ...p, ...changes } : p)),
});

/** Moves a piece to a new place, and on top of the others (as it was just touched). */
export function movePiece(t: SandboxTable, id: string, at: { x: number; y: number }): SandboxTable {
  const pieces = t.pieces ?? [];
  const piece = pieces.find((p) => p.id === id);
  if (!piece) return t;
  return { ...t, pieces: [...pieces.filter((p) => p.id !== id), { ...piece, x: Math.round(at.x), y: Math.round(at.y) }] };
}

/**
 * The pieces (of a kind, if given) a lasso has caught: any lying inside the shape it's drawn (closed back to its
 * start), or that its line passes over.
 */
export function piecesInShape(t: SandboxTable, shape: { x: number; y: number }[], kind?: PieceKind): string[] {
  if (!shape.length) return [];
  return (t.pieces ?? [])
    .filter((p) => {
      // Zones are part of the table's layout, not picked out with what's on it; nor is anything locked in place.
      if ((kind ? p.kind !== kind : onCloth(p)) || p.locked) return false;
      const { w, h } = pieceSizeOf(p);
      if (shape.some((q) => Math.abs(q.x - p.x) <= w / 2 && Math.abs(q.y - p.y) <= h / 2)) return true;
      return shape.length >= 3 && insideShape(p, shape);
    })
    .map((p) => p.id);
}

/** The longest a timer can be set for (99:59). */
export const TIMER_MAX = 99 * 60 + 59;

/**
 * A timer tapped: running, it pauses (keeping what's left); paused or new, it starts; run out, it's set back to
 * its full time.
 */
export function toggleTimer(t: SandboxTable, id: string, now: number = Date.now()): SandboxTable {
  const p = t.pieces?.find((q) => q.id === id);
  if (!p || p.kind !== 'timer') return t;
  if (p.endsAt !== undefined) {
    const left = Math.max(0, (p.endsAt - now) / 1000);
    return setPiece(t, id, left > 0 ? { endsAt: undefined, left } : { endsAt: undefined, left: undefined });
  }
  return setPiece(t, id, { endsAt: now + (p.left ?? p.value) * 1000, left: undefined });
}

/** How long a timer's set for, from what's typed: minutes ("5"), or minutes and seconds ("1:30"). Null if neither. */
export function parseTimerText(text: string): number | null {
  const m = text.trim().match(/^(\d{1,2})(?::(\d{1,2}))?$/);
  if (!m) return null;
  const secs = Number(m[1]) * 60 + (m[2] ? Number(m[2]) : 0);
  return secs > 0 ? Math.min(TIMER_MAX, secs) : null;
}

/** Seconds as m:ss (rounded up, so it shows 0:00 only once it's run out). */
export const timerText = (secs: number) => {
  const s = Math.ceil(Math.max(0, secs));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/** Something in a bag: a card, or a piece (as it was, though where it lay on the table is forgotten). */
export type BagItem = { card: SandboxCard; piece?: undefined } | { piece: TablePiece; card?: undefined };

/** Its id: a card's instance, or a piece's. */
export const itemKey = (i: BagItem) => (i.card ? i.card.iid : i.piece!.id);

/** What's in a bag, bottom first (one from before bags held pieces too reads its cards). */
export const bagItems = (p: TablePiece): BagItem[] => p.items ?? (p.cards ?? []).map((card) => ({ card }));

/**
 * What makes two things the same, for a supply: the same card (either way up), or a piece that looks just the
 * same (its kind and faces, color, shape, pictures, words and size; not where it lies or what it shows now).
 */
export function itemLook(i: BagItem): string {
  if (i.card) return `card:${i.card.deckId}:${i.card.cardId}`;
  const p = i.piece!;
  return JSON.stringify([p.kind, p.sides, p.color, p.shape, p.image, p.square, p.tokenShape, p.thickness ?? 1, p.label, p.scale ?? 1, p.spaces, p.first, p.look, p.w, p.h, p.faces ?? null, p.shadow]);
}

/** Whether things are one or more of the very same thing (what a supply can be made of). */
export const allAlike = (items: BagItem[]) => items.length > 0 && items.every((i) => itemLook(i) === itemLook(items[0]));

/** A thing as it's kept in a bag: no place on the table, nothing picked out. */
const bagged = (i: BagItem): BagItem => (i.card ? { card: i.card } : { piece: { ...i.piece!, x: 0, y: 0 } });

/** A fresh one of a thing (from a supply), under a new id. */
const freshOf = (i: BagItem, id: string): BagItem => (i.card ? { card: { ...i.card, iid: id } } : { piece: { ...i.piece!, id } });

const setBag = (t: SandboxTable, bagId: string, changes: Partial<TablePiece>): SandboxTable => ({
  ...t,
  pieces: (t.pieces ?? []).map((p) => (p.id === bagId ? { ...p, cards: undefined, ...changes } : p)),
});

/** The bag under a table point, if any (for things dropped onto it), but not one being moved itself. */
export const bagAt = (t: SandboxTable, x: number, y: number, except: string[] = []) =>
  [...(t.pieces ?? [])].reverse().find((p) => p.kind === 'bag' && !except.includes(p.id) && onPiece(p, x, y)) ?? null;

/** Whether things can go into a bag: anything, unless it's a supply, which takes back only what it supplies. */
export const bagTakes = (bag: TablePiece, items: BagItem[]) => !bag.supply || items.every((i) => itemLook(i) === itemLook(bag.supply!));

/**
 * Things put into a bag: on top of what's in it; or (`asSupply`) making it an endless supply of the first of
 * them. Into a supply, they just go (back into it). The caller takes them off the table.
 */
export function putInBag(t: SandboxTable, bagId: string, items: BagItem[], asSupply = false): SandboxTable {
  const bag = t.pieces?.find((p) => p.id === bagId);
  if (!bag || !items.length || bag.supply) return t;
  if (asSupply) return setBag(t, bagId, { items: [], supply: bagged(items[0]) });
  return setBag(t, bagId, { items: [...bagItems(bag), ...items.map(bagged)] });
}

/**
 * The top thing out of a bag (from a supply, a fresh one, called `id`): the table without it, and it. Null if
 * there's nothing.
 */
export function takeFromBag(t: SandboxTable, bagId: string, id: string): { table: SandboxTable; item: BagItem } | null {
  const bag = t.pieces?.find((p) => p.id === bagId);
  if (!bag) return null;
  if (bag.supply) return { table: t, item: freshOf(bag.supply, id) };
  const items = bagItems(bag);
  if (!items.length) return null;
  return { table: setBag(t, bagId, { items: items.slice(0, -1) }), item: items[items.length - 1] };
}

/** A bag's things in a new order, at random. */
export function shuffleBag(t: SandboxTable, bagId: string, random: () => number = Math.random): SandboxTable {
  const bag = t.pieces?.find((p) => p.id === bagId);
  return bag ? setBag(t, bagId, { items: shuffled(bagItems(bag), random) }) : t;
}

/** Things moved within a bag, as its search shows them (top first), as reorderStack does a stack's cards. */
export function reorderBag(t: SandboxTable, bagId: string, picked: number[], to: number): SandboxTable {
  const bag = t.pieces?.find((p) => p.id === bagId);
  if (!bag) return t;
  const topFirst = [...bagItems(bag)].reverse();
  const moving = picked.map((i) => topFirst[i]).filter((x): x is BagItem => !!x);
  const rest = topFirst.filter((x) => !moving.includes(x));
  const at = Math.max(0, Math.min(rest.length, to));
  return setBag(t, bagId, { items: [...rest.slice(0, at), ...moving, ...rest.slice(at)].reverse() });
}

/** Where things taken out of a bag are laid: just to its right. */
const besideBag = (bag: TablePiece) => ({ x: bag.x + pieceSizeOf(bag).w / 2 + CARD_W * 0.7, y: bag.y });

/**
 * A thing out of a bag put on the table at a point: a card as a new stack there (onto one already lying just
 * there), a piece where it's put (a die moved off any other).
 */
export function placeItem(t: SandboxTable, item: BagItem, at: { x: number; y: number }, stackId: string): SandboxTable {
  if (item.card) {
    const there = t.stacks.find((s) => Math.hypot(s.x - at.x, s.y - at.y) < 1);
    return putOnTable(t, [item.card], { ...at, angle: 0 }, stackId, there);
  }
  const piece = { ...item.piece!, x: Math.round(at.x), y: Math.round(at.y) };
  // Custom art comes out over every card.
  return separateDice(piece.kind === 'art' ? raiseArt(addPiece(t, piece), [piece.id]) : addPiece(t, piece), [piece.id]);
}

/** The top thing out of a bag, laid beside it (a card face up or down). The table as it was if there's nothing. */
export function drawFromBag(t: SandboxTable, bagId: string, id: string, faceUp?: boolean): SandboxTable {
  const bag = t.pieces?.find((p) => p.id === bagId);
  const out = takeFromBag(t, bagId, id);
  if (!bag || !out) return t;
  const item = out.item.card && faceUp !== undefined ? { card: { ...out.item.card, faceUp } } : out.item;
  return placeItem(out.table, item, besideBag(bag), id);
}

/**
 * Everything in a bag laid out beside it: its cards in one stack (in the bag's order), its pieces in rows below
 * that. Not a supply's (there's no end to it).
 */
export function emptyBag(t: SandboxTable, bagId: string, ids: () => string): SandboxTable {
  const bag = t.pieces?.find((p) => p.id === bagId);
  const items = bag && !bag.supply ? bagItems(bag) : [];
  if (!bag || !items.length) return t;
  const at = besideBag(bag);
  let table = setBag(t, bagId, { items: [] });
  const cards = items.flatMap((i) => (i.card ? [i.card] : []));
  if (cards.length) table = putOnTable(table, cards, { ...at, angle: 0 }, ids());
  const pieces = items.flatMap((i) => (i.piece ? [i.piece] : []));
  const step = Math.max(...pieces.map((p) => pieceSizeOf(p).w), 0) + DICE_SPACE * 4;
  const cols = Math.max(1, Math.ceil(Math.sqrt(pieces.length)));
  pieces.forEach((p, i) => {
    const spot = { x: at.x + CARD_W + (i % cols) * step, y: at.y - step / 2 + Math.floor(i / cols) * step };
    table = addPiece(table, { ...p, x: Math.round(spot.x), y: Math.round(spot.y) });
  });
  return separateDice(raiseArt(table, pieces.map((p) => p.id)), pieces.map((p) => p.id));
}

/** Things taken out of a bag (by their keys: see itemKey). */
export function removeBagItems(t: SandboxTable, bagId: string, keys: string[]): SandboxTable {
  const bag = t.pieces?.find((p) => p.id === bagId);
  return bag ? setBag(t, bagId, { items: bagItems(bag).filter((i) => !keys.includes(itemKey(i))) }) : t;
}

/** Where things taken out of a bag go: beside it. */
export const besideBagOf = (bag: TablePiece) => besideBag(bag);

/** A supply made an ordinary (empty) bag again. */
export const endSupply = (t: SandboxTable, bagId: string) => setBag(t, bagId, { supply: undefined });
/** Which of a track's spaces a table point is over (0 the first), within its spaces. */
export function trackSpaceAt(p: TablePiece, x: number, y: number): number {
  const k = p.scale ?? 1;
  const spaces = p.spaces ?? 10;
  // Along it: across (left to right), or down (top to bottom) if it stands up; numbered the other way if reversed.
  const along = p.vertical ? y - p.y : x - p.x;
  const start = -(trackSize(spaces).w * k) / 2 + TRACK_END * k;
  const place = Math.min(spaces - 1, Math.max(0, Math.floor((along - start) / (TRACK_SPACE * k))));
  return p.reversed ? spaces - 1 - place : place;
}

// ---- Copy and paste ----

/** What's been copied off a table: stacks and pieces, as they were (where they lay, too, to keep their layout). */
export interface TableClip {
  stacks: SandboxStack[];
  pieces: TablePiece[];
}

/** Stacks and pieces copied, as they are. */
export const copyItems = (t: SandboxTable, stackIds: string[], pieceIds: string[]): TableClip => ({
  stacks: t.stacks.filter((s) => stackIds.includes(s.id)),
  pieces: (t.pieces ?? []).filter((p) => pieceIds.includes(p.id)),
});

/** How many cards a copy holds (stacks' and bags'), against the table's limit. */
export const clipCards = (clip: TableClip) =>
  clip.stacks.reduce((n, s) => n + s.cards.length, 0) + clip.pieces.reduce((n, p) => n + bagItems(p).filter((i) => i.card).length, 0);

/**
 * A copy put on a table, its middle at a point, laid out as it was: every stack, card and piece new (new ids),
 * stacks and art over everything, dice off any others. Gives the table, and the new stacks' and pieces' ids.
 */
export function pasteItems(t: SandboxTable, clip: TableClip, at: { x: number; y: number }, ids: () => string) {
  const xs = [...clip.stacks.map((s) => s.x), ...clip.pieces.map((p) => p.x)];
  const ys = [...clip.stacks.map((s) => s.y), ...clip.pieces.map((p) => p.y)];
  if (!xs.length) return { table: t, stackIds: [] as string[], pieceIds: [] as string[] };
  const mid = { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
  const place = (x: number, y: number) => ({
    x: Math.round(Math.min(TABLE_W, Math.max(0, x - mid.x + at.x))),
    y: Math.round(Math.min(TABLE_H, Math.max(0, y - mid.y + at.y))),
  });
  const fresh = (c: SandboxCard): SandboxCard => ({ ...c, iid: ids() });
  // A group copied is a new group of its own (each group's things, together in it).
  const groups = new Map<string, string>();
  const group = (g: string | undefined) => (g ? { group: groups.get(g) ?? (groups.set(g, ids()), groups.get(g)!) } : {});
  const stacks = clip.stacks.map((s) => ({ ...s, ...place(s.x, s.y), id: ids(), cards: s.cards.map(fresh), ...group(s.group) }));
  const freshItem = (i: BagItem): BagItem => (i.card ? { card: fresh(i.card) } : { piece: { ...i.piece!, id: ids() } });
  const pieces = clip.pieces.map((p) => ({
    ...p,
    ...place(p.x, p.y),
    id: ids(),
    ...group(p.group),
    // A bag's things are new ones too; a timer starts again, stopped.
    ...(p.items ? { items: p.items.map(freshItem) } : {}),
    ...(p.supply ? { supply: freshItem(p.supply) } : {}),
    ...(p.kind === 'timer' ? { endsAt: undefined, left: undefined } : {}),
  }));
  const pieceIds = pieces.map((p) => p.id);
  let table: SandboxTable = { ...t, stacks: [...t.stacks, ...stacks], pieces: [...(t.pieces ?? []), ...pieces] };
  table = separateDice(raiseArt(table, pieceIds), pieceIds);
  return { table, stackIds: stacks.map((s) => s.id), pieceIds };
}

/** What a piece is called (in a menu's title, or a search). */
export function pieceName(p: TablePiece): string {
  if (p.kind === 'die') return `d${p.sides ?? 6}`;
  if (p.kind === 'meeple') return PIECE_SHAPES.find((s) => s.shape === (p.shape ?? 'meeple'))?.name ?? 'Piece';
  if (p.label) return p.label;
  return p.kind[0].toUpperCase() + p.kind.slice(1);
}

// ---- Custom art's layer among the cards ----

/** Where custom art lies among the stacks: the index of the stack it's just over (-1 under them all). */
export const artLevel = (t: SandboxTable, art: TablePiece) => (art.over ? t.stacks.findIndex((s) => s.id === art.over) : -1);

/** The pieces that turn to any angle, as cards do: custom art, and dice. */
export const turnsFreely = (p: Pick<TablePiece, 'kind'>) => p.kind === 'art' || p.kind === 'die';

/**
 * Stacks and pieces turned by the rotation slider, to `deg` for the first of them. One thing turns where it lies.
 * Several turn together round their middle, as one: each carried round it and turned by as much (pieces that don't
 * turn to any angle, see turnsFreely, stay upright), so their layout turns with them. A locked stack still turns where
 * it lies (as it still flips); a locked piece stays as it is.
 */
export function rotateItems(t: SandboxTable, stackIds: string[], pieceIds: string[], deg: number): SandboxTable {
  const stacks = t.stacks.filter((s) => stackIds.includes(s.id));
  const pieces = (t.pieces ?? []).filter((p) => pieceIds.includes(p.id));
  const first = stacks[0]?.angle ?? pieces[0]?.angle ?? 0;
  const by = deg - first;
  if (!by) return t;
  // Their middle: the middle of the box round everything that moves.
  const moving = [...stacks.filter((s) => !staysPut(t, s)), ...pieces.filter((p) => !staysPut(t, p))];
  const xs = moving.map((m) => m.x);
  const ys = moving.map((m) => m.y);
  const mid = moving.length ? { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 } : { x: 0, y: 0 };
  const turned = rotatePieces(rotateStacks(t, stackIds, mid, by, { x: 0, y: 0 }), pieceIds, mid, by, { x: 0, y: 0 });
  // (Kept in the order they lay: rotateStacks puts the moved ones on top.) A locked stack turns where it lies.
  const byId = new Map(turned.stacks.map((s) => [s.id, s]));
  return {
    ...turned,
    stacks: t.stacks.map((s) => (stackIds.includes(s.id) ? (staysPut(t, s) ? { ...s, angle: normalizeAngle(s.angle + by) } : byId.get(s.id)!) : s)),
  };
}

/** Custom art brought over every card (as a stack moved is). */
export const raiseArt = (t: SandboxTable, ids: string[]): SandboxTable => {
  const top = t.stacks[t.stacks.length - 1]?.id;
  return { ...t, pieces: (t.pieces ?? []).map((p) => (p.kind === 'art' && ids.includes(p.id) ? { ...p, over: top } : p)) };
};

/** What custom art carries when it's moved (see ridersOf): stacks and pieces. */
export type Riders = { stackIds: string[]; pieceIds: string[] };

/**
 * What custom art carries when it's dragged (unless its `carry` is off): everything whose middle lies on it, over it
 * (cards and other art above it; every other piece lies over all art anyway), and not locked or in a group; and what
 * lies on any art carried, in turn. Zones and card spots, painted on the cloth, stay with the table.
 */
export function ridersOf(t: SandboxTable, artId: string): Riders {
  const art = t.pieces?.find((p) => p.id === artId);
  if (!art || art.kind !== 'art' || art.carry === false) return { stackIds: [], pieceIds: [] };
  const order = flatOrder(t).map((e) => ('stack' in e ? e.stack.id : e.piece.id));
  const level = (id: string) => order.indexOf(id);
  const free = (x: { locked?: boolean; group?: string }) => !x.locked && !x.group;
  const on = (a: TablePiece, x: number, y: number) => {
    const { w, h } = pieceSizeOf(a);
    const d = inPiece(a, x, y);
    return Math.abs(d.x) <= w / 2 && Math.abs(d.y) <= h / 2;
  };
  const stackIds = new Set<string>();
  const pieceIds = new Set<string>();
  const arts = [art];
  for (let i = 0; i < arts.length; i++) {
    const a = arts[i];
    for (const s of t.stacks) if (!stackIds.has(s.id) && free(s) && level(s.id) > level(a.id) && on(a, s.x, s.y)) stackIds.add(s.id);
    for (const p of t.pieces ?? []) {
      if (p.id === artId || pieceIds.has(p.id) || onCloth(p) || !free(p) || !on(a, p.x, p.y)) continue;
      if (p.kind === 'art') {
        if (level(p.id) < level(a.id)) continue;
        arts.push(p);
      }
      pieceIds.add(p.id);
    }
  }
  return { stackIds: t.stacks.filter((s) => stackIds.has(s.id)).map((s) => s.id), pieceIds: [...pieceIds] };
}

/** A table point carried round `pivot` by `turn` degrees (clockwise), then moved `by`. */
export function carryPoint(p: { x: number; y: number }, pivot: { x: number; y: number }, by: { x: number; y: number }, turn: number) {
  const r = (turn * Math.PI) / 180;
  const dx = p.x - pivot.x;
  const dy = p.y - pivot.y;
  return { x: pivot.x + dx * Math.cos(r) - dy * Math.sin(r) + by.x, y: pivot.y + dx * Math.sin(r) + dy * Math.cos(r) + by.y };
}

/**
 * Custom art's riders (see ridersOf) moved with it: carried round where it was (`pivot`) by its turn, then on by as far
 * as it went. Every layer stays as it was: a board carried keeps lying under what it lay under (not raised over every
 * card, as art moved alone is: see raiseArt), and what was on it still is.
 */
export function carryRiders(t: SandboxTable, riders: Riders, pivot: { x: number; y: number }, by: { x: number; y: number }, turn: number): SandboxTable {
  const stackSet = new Set(riders.stackIds);
  const pieceSet = new Set(riders.pieceIds);
  const at = (p: { x: number; y: number }) => {
    const to = carryPoint(p, pivot, by, turn);
    return { x: Math.round(to.x), y: Math.round(to.y) };
  };
  const movedStacks = t.stacks.map((s) => (stackSet.has(s.id) ? { ...s, ...at(s), angle: normalizeAngle(s.angle + turn) } : s));
  const movedPieces = (t.pieces ?? []).map((p) =>
    pieceSet.has(p.id) ? { ...p, ...at(p), ...(turnsFreely(p) && turn ? { angle: normalizeAngle((p.angle ?? 0) + turn) } : {}) } : p,
  );
  return { ...t, stacks: movedStacks, pieces: movedPieces };
}

/**
 * Custom art (or a zone, or card spot) whose stack has gone (taken up, put into another, off the table) keeps its
 * place: over the nearest stack that was under it before and is still there (or under every card, if none). `prev`
 * is the table before.
 */
export function keepArtLevels(prev: SandboxTable, next: SandboxTable): SandboxTable {
  const here = new Set(next.stacks.map((s) => s.id));
  if (!(next.pieces ?? []).some((p) => liesFlat(p) && p.over && !here.has(p.over))) return next;
  const pieces = next.pieces!.map((p) => {
    if (!liesFlat(p) || !p.over || here.has(p.over)) return p;
    let k = prev.stacks.findIndex((s) => s.id === p.over);
    while (k >= 0 && !here.has(prev.stacks[k].id)) k--;
    return { ...p, over: k >= 0 ? prev.stacks[k].id : undefined };
  });
  return { ...next, pieces };
}

/**
 * Whether a piece lies flat among the cards, layered with them: custom art, zones and card spots (each over a stack,
 * `over`, or under every card; those at one place in the order they're kept).
 */
export const liesFlat = (p: Pick<TablePiece, 'kind'>) => p.kind === 'art' || onCloth(p);

/** The faintest a zone or card spot is drawn (see `opacity`). */
export const ZONE_OPACITY_MIN = 0.1;

/** Every stack and everything lying flat, bottom first, as they're drawn. */
export function flatOrder(t: SandboxTable): ({ stack: SandboxStack } | { piece: TablePiece })[] {
  const here = new Set(t.stacks.map((s) => s.id));
  const flat = (t.pieces ?? []).filter(liesFlat);
  return [
    ...flat.filter((p) => !p.over || !here.has(p.over)).map((piece) => ({ piece })),
    ...t.stacks.flatMap((stack) => [{ stack }, ...flat.filter((p) => p.over === stack.id).map((piece) => ({ piece }))]),
  ];
}

/** Whether one flat piece lies over another (see flatOrder). */
export function liesOver(t: SandboxTable, a: string, b: string): boolean {
  const order = flatOrder(t).map((e) => ('stack' in e ? e.stack.id : e.piece.id));
  return order.indexOf(a) > order.indexOf(b);
}

/**
 * Something lying flat (custom art, a zone, a card spot) moved among the layers, as a stack is (see moveLayer): to
 * the back (under every card), the front (over every card), or down or up past the nearest thing it overlaps (a
 * stack, or another lying flat).
 */
export function layerFlat(t: SandboxTable, id: string, to: 'back' | 'down' | 'up' | 'front', size: CardSize): SandboxTable {
  const order = flatOrder(t);
  const i = order.findIndex((e) => 'piece' in e && e.piece.id === id);
  if (i < 0) return t;
  const me = order[i];
  const boxOfEntry = (e: (typeof order)[number]) => ('stack' in e ? stackBox(e.stack, size) : pieceBox(e.piece));
  const mine = boxOfEntry(me);
  const overlaps = (e: (typeof order)[number]) => {
    const b = boxOfEntry(e);
    return b.x < mine.x + mine.w && b.x + b.w > mine.x && b.y < mine.y + mine.h && b.y + b.h > mine.y;
  };
  const rest = order.filter((_, k) => k !== i);
  let at: number;
  if (to === 'back') at = 0;
  else if (to === 'front') at = rest.length;
  else if (to === 'down') {
    // Under the nearest thing under it that it overlaps.
    let k = i - 1;
    while (k >= 0 && !overlaps(order[k])) k--;
    if (k < 0) return t;
    at = k;
  } else {
    // Over the nearest thing over it that it overlaps.
    let k = i + 1;
    while (k < order.length && !overlaps(order[k])) k++;
    if (k >= order.length) return t;
    at = k;
  }
  const next = [...rest.slice(0, at), me, ...rest.slice(at)];
  if (next.every((e, k) => e === order[k])) return t;
  // Each flat piece over the stack just under it (or none), in the new order among the rest.
  const overOf = new Map<string, string | undefined>();
  let under: string | undefined;
  for (const e of next) {
    if ('stack' in e) under = e.stack.id;
    else overOf.set(e.piece.id, under);
  }
  const flatIds = next.flatMap((e) => ('piece' in e ? [e.piece.id] : []));
  const byId = new Map((t.pieces ?? []).map((p) => [p.id, p]));
  // The flat pieces take the places they had in the list, in their new order; the rest stay where they are.
  let n = 0;
  const pieces = (t.pieces ?? []).map((p) => {
    if (!liesFlat(p)) return p;
    const q = byId.get(flatIds[n++])!;
    const over = overOf.get(q.id);
    return { ...q, over };
  });
  return { ...t, pieces };
}

/** Takes a piece off the table. */
export const removePiece = (t: SandboxTable, id: string): SandboxTable => ({ ...t, pieces: (t.pieces ?? []).filter((p) => p.id !== id) });

/** Whether a piece carries the player's own pictures (custom art, a token's picture, a die's or coin's own faces): the kind the trash keeps. */
export const isCustomPiece = (p: TablePiece): boolean => p.kind === 'art' || !!p.image || !!p.faces?.some(Boolean);

/**
 * Takes a piece off the table: a custom one (see isCustomPiece) goes into the trash, with the cards, to be put back;
 * anything else just goes.
 */
export function trashPiece(t: SandboxTable, id: string): SandboxTable {
  const piece = (t.pieces ?? []).find((p) => p.id === id);
  const gone = removePiece(t, id);
  if (!piece || !isCustomPiece(piece)) return gone;
  const { group: _g, over: _o, ...kept } = piece;
  return { ...gone, trashPieces: [...(t.trashPieces ?? []), kept] };
}

/** Takes pieces out of the trash (by id), e.g. to put them back on the table. */
export const takePiecesFromTrash = (t: SandboxTable, ids: string[]): SandboxTable => ({ ...t, trashPieces: (t.trashPieces ?? []).filter((p) => !ids.includes(p.id)) });

/**
 * The table as if brand new: no cards (on it, in hands or in the trash), no pieces, nothing locked. What it's called,
 * how it looks and its settings stay, and so does its save point.
 */
export function clearTable(t: SandboxTable): SandboxTable {
  const { pieces: _p, trash: _t, trashPieces: _tp, lockedGroups: _l, ...rest } = t;
  return { ...rest, stacks: [], hands: t.hands.map(() => []) };
}

/** A die's roll: any of its faces, each as likely. */
export const rollDie = (sides: number, random: () => number = Math.random) => 1 + Math.min(sides - 1, Math.floor(random() * sides));

/** How far a thrown die tumbles across the table (table units), and how near the table's edge it can end up. */
export const THROW_MIN = 30;
export const THROW_MAX = 70;
const THROW_EDGE = 40;

/**
 * Throws dice: each lands on a new face a little way off, in its own random direction (kept on the table). Gives
 * the table as they land, and where each set off from relative to where it landed (for it to tumble across).
 */
/** The turn a rolled die comes to rest at: any way round, as a real one lands (whole degrees). */
const landingAngle = (random: () => number) => normalizeAngle(Math.round(random() * 360));

export function throwDice(t: SandboxTable, ids: string[], random: () => number = Math.random) {
  let table = t;
  // Coins flip and spinners spin, where they lie.
  for (const p of (t.pieces ?? []).filter((q) => ids.includes(q.id))) {
    if (p.kind === 'coin') table = setPiece(table, p.id, { value: random() < 0.5 ? 1 : 2 });
    if (p.kind === 'spinner') table = setPiece(table, p.id, { value: Math.floor(random() * 360) });
  }
  const dice = (t.pieces ?? []).filter((p) => p.kind === 'die' && ids.includes(p.id));
  for (const d of dice) {
    // One that rolls in place stays where it is; the rest go a little way off.
    if (d.rollInPlace) {
      table = setPiece(table, d.id, { value: rollDie(d.sides ?? 6, random), angle: landingAngle(random) });
      continue;
    }
    const a = random() * Math.PI * 2;
    const dist = THROW_MIN + random() * (THROW_MAX - THROW_MIN);
    const x = Math.round(Math.min(TABLE_W - THROW_EDGE, Math.max(THROW_EDGE, d.x + Math.cos(a) * dist)));
    const y = Math.round(Math.min(TABLE_H - THROW_EDGE, Math.max(THROW_EDGE, d.y + Math.sin(a) * dist)));
    table = setPiece(table, d.id, { value: rollDie(d.sides ?? 6, random), x, y, angle: landingAngle(random) });
  }
  // None lands on another (those rolling in place stay put; the others come to rest beside them).
  table = separateDice(
    table,
    dice.filter((d) => !d.rollInPlace).map((d) => d.id),
  );
  const from: Record<string, { dx: number; dy: number }> = {};
  for (const p of (t.pieces ?? []).filter((q) => ids.includes(q.id) && rollable(q))) {
    const now = table.pieces!.find((q) => q.id === p.id)!;
    from[p.id] = { dx: now.x - p.x, dy: now.y - p.y };
  }
  return { table, from };
}

/** The room kept between dice that lie side by side (table units). */
export const DICE_SPACE = 4;

/**
 * Dice moved apart so none lies on another: each die among `movable` that overlaps another die is pushed off it
 * the shortest way (side to side or up and down), and two movable ones that overlap are each pushed half way.
 * Dice not among them stay where they are. Kept on the table.
 */
export function separateDice(t: SandboxTable, movable: string[]): SandboxTable {
  const pieces = t.pieces ?? [];
  const dice = pieces.filter((p) => p.kind === 'die');
  const can = new Set(movable.filter((id) => dice.some((d) => d.id === id)));
  if (!can.size || dice.length < 2) return t;
  const at = new Map(dice.map((d) => [d.id, { x: d.x, y: d.y }]));
  for (let pass = 0; pass < 12; pass++) {
    let moved = false;
    for (let i = 0; i < dice.length; i++) {
      for (let j = i + 1; j < dice.length; j++) {
        const a = dice[i];
        const b = dice[j];
        const ma = can.has(a.id);
        const mb = can.has(b.id);
        if (!ma && !mb) continue;
        const pa = at.get(a.id)!;
        const pb = at.get(b.id)!;
        const need = (pieceSizeOf(a).w + pieceSizeOf(b).w) / 2 + DICE_SPACE;
        const dx = pa.x - pb.x;
        const dy = pa.y - pb.y;
        const ox = need - Math.abs(dx);
        const oy = need - Math.abs(dy);
        if (ox <= 0 || oy <= 0) continue;
        // The shortest way out; one lying exactly on another goes right.
        const push = ox < oy ? { x: (dx < 0 ? -1 : 1) * ox, y: 0 } : { x: 0, y: (dy < 0 ? -1 : 1) * oy };
        const share = ma && mb ? 0.5 : 1;
        if (ma) at.set(a.id, { x: pa.x + push.x * share, y: pa.y + push.y * share });
        if (mb) at.set(b.id, { x: pb.x - push.x * share, y: pb.y - push.y * share });
        moved = true;
      }
    }
    if (!moved) break;
  }
  let changed = false;
  const next = pieces.map((p) => {
    const q = at.get(p.id);
    if (!q || !can.has(p.id)) return p;
    const x = Math.round(Math.min(TABLE_W - THROW_EDGE, Math.max(THROW_EDGE, q.x)));
    const y = Math.round(Math.min(TABLE_H - THROW_EDGE, Math.max(THROW_EDGE, q.y)));
    if (x === p.x && y === p.y) return p;
    changed = true;
    return { ...p, x, y };
  });
  return changed ? { ...t, pieces: next } : t;
}

/** Moves pieces by the same amount each (a group dragged together), on top of the others. Dice end up apart. */
export function movePieces(t: SandboxTable, ids: string[], by: { x: number; y: number }): SandboxTable {
  const pieces = t.pieces ?? [];
  // Locked ones stay put.
  const moving = pieces.filter((p) => ids.includes(p.id) && !staysPut(t, p)).map((p) => ({ ...p, x: Math.round(p.x + by.x), y: Math.round(p.y + by.y) }));
  ids = moving.map((p) => p.id);
  if (!moving.length) return t;
  return separateDice({ ...t, pieces: [...pieces.filter((p) => !ids.includes(p.id)), ...moving] }, ids);
}

/**
 * Things read in rows as they lie: down the table, a new row wherever one's half of `tall` or more below the row's
 * first; each row left to right.
 */
export function rowsAsLaid<T extends { x: number; y: number }>(items: T[], tall: number): T[][] {
  const rows: T[][] = [];
  for (const i of [...items].sort((a, b) => a.y - b.y)) {
    const row = rows[rows.length - 1];
    if (row && i.y - row[0].y < tall / 2) row.push(i);
    else rows.push([i]);
  }
  return rows.map((r) => r.sort((a, b) => a.x - b.x));
}

/** How many go in each row of a grid of `n` as near square as it gets. */
export function squareRows(n: number): number[] {
  const cols = Math.max(1, Math.ceil(Math.sqrt(n)));
  return Array.from({ length: Math.ceil(n / cols) }, (_, r) => Math.min(cols, n - r * cols));
}

/**
 * The rows things lie in, if they make a shape worth keeping (see gridItems): one row, one column, or rows of two or
 * more each, each in a row half of `wide` or more from the next. A scatter (rows of one among longer ones) isn't,
 * and nor is a pile (all on top of each other).
 */
export function keptRows(rows: { x: number }[][], wide: number): number[] | null {
  const apart = rows.every((r) => r.every((i, n) => n === 0 || i.x - r[n - 1].x >= wide / 2));
  return apart && (rows.every((r) => r.length === 1) || rows.every((r) => r.length >= 2)) ? rows.map((r) => r.length) : null;
}

/** Whether moving things by these amounts only shifts them all together (within a point), so their shape stays. */
function onlyShifted(moves: { dx: number; dy: number }[]): boolean {
  return moves.every((m) => Math.abs(m.dx - moves[0].dx) <= 1 && Math.abs(m.dy - moves[0].dy) <= 1);
}

/**
 * Dice lined up in a tight grid, in the order they lay (top to bottom, left to right), round where they were on the
 * whole, each set straight (however it landed). With `keepShape` (the grid button), rows they already lie in are kept
 * (see keptRows), unless that would change nothing; otherwise rows of as many as make it near square. Other dice in
 * the way move aside.
 */
export function gridDice(t: SandboxTable, ids: string[], keepShape = false): SandboxTable {
  const dice = (t.pieces ?? []).filter((p) => p.kind === 'die' && ids.includes(p.id));
  if (dice.length < 2) return t;
  const cell = Math.max(...dice.map((d) => pieceSizeOf(d).w)) + DICE_SPACE;
  // The middle of the box round them (not their average, which a short last row pulls aside, so tapping again
  // would creep).
  const xs = dice.map((d) => d.x);
  const ys = dice.map((d) => d.y);
  const mid = { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
  // Read in rows: those within half a die of each other's height count as one row.
  const rows = rowsAsLaid(dice, cell);
  const order = rows.flat();
  const spotsFor = (counts: number[]) => {
    const cols = Math.max(...counts);
    const at: { x: number; y: number }[] = [];
    counts.forEach((n, r) => {
      for (let c = 0; c < n; c++) at.push({ x: Math.round(mid.x + (c - (cols - 1) / 2) * cell), y: Math.round(mid.y + (r - (counts.length - 1) / 2) * cell) });
    });
    return at;
  };
  const kept = keepShape ? keptRows(rows, cell) : null;
  let spots = kept ? spotsFor(kept) : spotsFor(squareRows(order.length));
  // Already lined up like that (only shifted, none turned): the near-square grid instead.
  if (kept && order.every((d) => !d.angle) && onlyShifted(order.map((d, i) => ({ dx: spots[i].x - d.x, dy: spots[i].y - d.y })))) {
    spots = spotsFor(squareRows(order.length));
  }
  const placed = new Map(order.map((d, i) => [d.id, { ...spots[i], angle: 0 }]));
  const pieces = (t.pieces ?? []).map((p) => (placed.has(p.id) ? { ...p, ...placed.get(p.id)! } : p));
  const others = pieces.filter((p) => p.kind === 'die' && !placed.has(p.id)).map((p) => p.id);
  return separateDice({ ...t, pieces }, others);
}

/**
 * Which handful a piece can be scooped up into while one's dragged (see clusterSlot): dice with dice; meeples,
 * pawns, cubes, discs and tokens (standees too) with each other; nothing else (not coins).
 */
export function handfulOf(p: TablePiece): 'dice' | 'pieces' | null {
  if (p.kind === 'die') return 'dice';
  if (p.kind === 'meeple' || p.kind === 'token') return 'pieces';
  return null;
}

/**
 * Where the `i`th piece of a handful sits round the first (under the finger), as a share of a piece's size: a
 * tight clump spiraling out (each a golden angle round from the last), so a handful of any size looks heaped.
 */
export function clusterSlot(i: number): { x: number; y: number } {
  if (i <= 0) return { x: 0, y: 0 };
  const r = 0.3 * Math.sqrt(i);
  const a = i * 2.39996;
  return { x: r * Math.cos(a), y: r * Math.sin(a) };
}

/**
 * A handful set down in a square grid (rows of as many as make it near square), in the order they were scooped up,
 * round `mid`, square to the screen however the table's turned (`turn`, degrees, as cameraAngle), all of it kept on
 * the table and over what's there. Other dice in the way move aside.
 */
export function setDownHandful(t: SandboxTable, ids: string[], mid: { x: number; y: number }, turn = 0): SandboxTable {
  const all = t.pieces ?? [];
  const hand = ids.map((id) => all.find((p) => p.id === id)).filter((p): p is TablePiece => !!p && !staysPut(t, p));
  if (!hand.length) return t;
  const dice = hand.every((p) => p.kind === 'die');
  const cell = Math.max(...hand.map((p) => Math.max(pieceSizeOf(p).w, pieceSizeOf(p).h))) + (dice ? DICE_SPACE * 2 : GRID_ITEMS_GAP / 2);
  const cols = Math.ceil(Math.sqrt(hand.length));
  const rows = Math.ceil(hand.length / cols);
  const r = (turn * Math.PI) / 180;
  const cos = Math.cos(r);
  const sin = Math.sin(r);
  // Across and down the screen, then into the table's own directions (the screen is the table turned by `turn`).
  const spots = hand.map((_, i) => {
    const sx = ((i % cols) - (cols - 1) / 2) * cell;
    const sy = (Math.floor(i / cols) - (rows - 1) / 2) * cell;
    return { x: mid.x + sx * cos + sy * sin, y: mid.y - sx * sin + sy * cos };
  });
  const back = keepGroupOnTable(spots);
  const placed = new Map(hand.map((p, i) => [p.id, { ...p, x: Math.round(spots[i].x + back.x), y: Math.round(spots[i].y + back.y) }]));
  const pieces = [...all.filter((p) => !placed.has(p.id)), ...placed.values()];
  return dice ? separateDice({ ...t, pieces }, pieces.filter((p) => p.kind === 'die' && !placed.has(p.id)).map((p) => p.id)) : { ...t, pieces };
}

/** The room between things laid out in a grid (see gridItems), and between pasted copies (see pasteCopies). */
export const GRID_ITEMS_GAP = 16;

/**
 * Where boxes of these sizes go in an even grid, about a middle: `counts` in each row (by default rows of as many as
 * make it near square), each filled from the left, each column as wide as its widest, each row as tall as its
 * tallest, with GRID_ITEMS_GAP between.
 */
export function gridSpots(sizes: { w: number; h: number }[], mid: { x: number; y: number }, counts = squareRows(sizes.length)): { x: number; y: number }[] {
  // Each box's row and column.
  const cells = counts.flatMap((n, r) => Array.from({ length: n }, (_, c) => ({ r, c })));
  const cols = Math.max(0, ...counts);
  const rows = counts.length;
  const colW = Array.from({ length: cols }, (_, c) => Math.max(0, ...sizes.filter((_, i) => cells[i].c === c).map((s) => s.w)));
  const rowH = Array.from({ length: rows }, (_, r) => Math.max(0, ...sizes.filter((_, i) => cells[i].r === r).map((s) => s.h)));
  const across = colW.reduce((a, b) => a + b, 0) + GRID_ITEMS_GAP * (cols - 1);
  const down = rowH.reduce((a, b) => a + b, 0) + GRID_ITEMS_GAP * (rows - 1);
  // Each column's and row's middle, from the grid's left and top.
  const colMid = colW.map((w, c) => colW.slice(0, c).reduce((a, b) => a + b + GRID_ITEMS_GAP, 0) + w / 2);
  const rowMid = rowH.map((h, r) => rowH.slice(0, r).reduce((a, b) => a + b + GRID_ITEMS_GAP, 0) + h / 2);
  return sizes.map((_, i) => ({
    x: Math.round(Math.min(TABLE_W, Math.max(0, mid.x - across / 2 + colMid[cells[i].c]))),
    y: Math.round(Math.min(TABLE_H, Math.max(0, mid.y - down / 2 + rowMid[cells[i].r]))),
  }));
}

/**
 * What's laid out as one thing each: every stack and piece on its own (its box as it lies, or, with `flat`, upright),
 * or all of a group together (its box round all of it). Each with its box, middle, and the stacks and pieces in it.
 */
function layoutUnits(t: SandboxTable, stacks: SandboxStack[], pieces: TablePiece[], size: CardSize, flat: boolean) {
  const live = liveGroups(t);
  const groupOf = (g: string | undefined) => (g && live.has(g) ? g : undefined);
  const units = new Map<string, { box: Box; stackIds: string[]; pieceIds: string[]; straighten: boolean }>();
  const add = (key: string, box: Box, stack: string | null, piece: string | null, straighten: boolean) => {
    const u = units.get(key);
    if (u) {
      u.box = unionOfBoxes([u.box, box]);
      if (stack) u.stackIds.push(stack);
      if (piece) u.pieceIds.push(piece);
    } else units.set(key, { box, stackIds: stack ? [stack] : [], pieceIds: piece ? [piece] : [], straighten });
  };
  for (const s of stacks) {
    const g = groupOf(s.group);
    const { w, h } = cardSizeOf(s.cards[s.cards.length - 1], size);
    add(g ?? s.id, g || !flat ? stackBox(s, size) : { x: s.x - w / 2, y: s.y - h / 2, w, h }, s.id, null, !g);
  }
  for (const p of pieces) {
    const g = groupOf(p.group);
    const { w, h } = pieceSizeOf(p);
    add(g ?? p.id, g || !flat ? pieceBox(p) : { x: p.x - w / 2, y: p.y - h / 2, w, h }, null, p.id, !g);
  }
  return [...units.values()].map((u) => ({ ...u, x: u.box.x + u.box.w / 2, y: u.box.y + u.box.h / 2, w: u.box.w, h: u.box.h }));
}

/** The ways what's picked out can be lined up (see alignItems). */
export type Alignment = 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom' | 'spreadAcross' | 'spreadDown';

/**
 * Whatever's picked out lined up with the others: by its left edges, its centers (across), its right edges, its top
 * edges, its middles (down) or its bottom edges, all to the box round them all; or (three or more) spread so the
 * room between each is the same, the outer two staying put. Each as it lies (a turned one by the box round it), none
 * turned; a group goes as one. Locked ones stay where they are.
 */
export function alignItems(t: SandboxTable, stackIds: string[], pieceIds: string[], how: Alignment, size: CardSize): SandboxTable {
  const stacks = t.stacks.filter((s) => stackIds.includes(s.id) && !staysPut(t, s));
  const pieces = (t.pieces ?? []).filter((p) => pieceIds.includes(p.id) && !staysPut(t, p));
  const items = layoutUnits(t, stacks, pieces, size, false);
  if (items.length < 2 || ((how === 'spreadAcross' || how === 'spreadDown') && items.length < 3)) return t;
  const across = how === 'spreadAcross';
  const all = unionOfBoxes(items.map((i) => i.box));
  const moves = new Map<string, { dx: number; dy: number }>();
  const send = (u: (typeof items)[number], dx: number, dy: number) => {
    for (const id of [...u.stackIds, ...u.pieceIds]) moves.set(id, { dx, dy });
  };
  if (how === 'spreadAcross' || how === 'spreadDown') {
    // In order along the line, the room left over shared out between them.
    const along = (i: (typeof items)[number]) => (across ? i.box.x : i.box.y);
    const length = (i: (typeof items)[number]) => (across ? i.box.w : i.box.h);
    const order = [...items].sort((a, b) => along(a) + length(a) / 2 - (along(b) + length(b) / 2));
    const first = along(order[0]);
    const last = along(order[order.length - 1]) + length(order[order.length - 1]);
    const gap = (last - first - order.reduce((n, i) => n + length(i), 0)) / (order.length - 1);
    let at = first;
    for (const u of order) {
      send(u, across ? at - u.box.x : 0, across ? 0 : at - u.box.y);
      at += length(u) + gap;
    }
  } else {
    for (const u of items) {
      const dx = how === 'left' ? all.x - u.box.x : how === 'right' ? all.x + all.w - (u.box.x + u.box.w) : how === 'center' ? all.x + all.w / 2 - u.x : 0;
      const dy = how === 'top' ? all.y - u.box.y : how === 'bottom' ? all.y + all.h - (u.box.y + u.box.h) : how === 'middle' ? all.y + all.h / 2 - u.y : 0;
      send(u, dx, dy);
    }
  }
  const moved = <T extends { id: string; x: number; y: number }>(item: T): T => {
    const m = moves.get(item.id);
    return m ? { ...item, x: Math.round(item.x + m.dx), y: Math.round(item.y + m.dy) } : item;
  };
  return { ...t, stacks: t.stacks.map(moved), pieces: (t.pieces ?? []).map(moved) };
}

/**
 * Whatever's picked out (stacks and pieces) laid out in an even grid, sized to fit each (see gridSpots) so none
 * overlaps another, in the order they lay (top to bottom, left to right), round where they were on the whole; each
 * set straight. A group's laid out as one thing, as it is (see groupItems). Dice alone line up tight, as dice (see
 * gridDice). With `keepShape` (the grid button), rows they already lie in (a row, a column, or rows of two or more)
 * are kept, each tidied, unless that would change nothing: then, as without it, rows of as many as make it near
 * square. Locked ones (and zones) stay where they are.
 */
export function gridItems(t: SandboxTable, stackIds: string[], pieceIds: string[], size: CardSize, keepShape = false): SandboxTable {
  const stacks = t.stacks.filter((s) => stackIds.includes(s.id) && !staysPut(t, s));
  const pieces = (t.pieces ?? []).filter((p) => pieceIds.includes(p.id) && !staysPut(t, p) && !onCloth(p));
  const live = liveGroups(t);
  const groupOf = (g: string | undefined) => (g && live.has(g) ? g : undefined);
  if (!stacks.length && pieces.every((p) => p.kind === 'die' && !groupOf(p.group))) return gridDice(t, pieces.map((p) => p.id), keepShape);
  const items = layoutUnits(t, stacks, pieces, size, true);
  if (items.length < 2) return t;
  // The middle of the box round them all (not their average, which a short last row pulls aside, so tapping again
  // would creep). Laid out, the grid's box is the same box, so another tap leaves it where it is.
  const around = unionOfBoxes(items.map((i) => i.box));
  const mid = { x: around.x + around.w / 2, y: around.y + around.h / 2 };
  // Read in rows: those within half a typical height of each other count as one row.
  const tall = [...items].map((i) => i.h).sort((a, b) => a - b)[Math.floor(items.length / 2)];
  const rows = rowsAsLaid(items, tall);
  const order = rows.flat();
  const wide = [...items].map((i) => i.w).sort((a, b) => a - b)[Math.floor(items.length / 2)];
  const kept = keepShape ? keptRows(rows, wide) : null;
  let spots = gridSpots(order, mid, kept ?? undefined);
  if (kept) {
    // Already laid out like that (only shifted, none to set straight): the near-square grid instead.
    const turned = order.some(
      (u) =>
        u.straighten &&
        (stacks.some((s) => u.stackIds.includes(s.id) && s.angle) || pieces.some((p) => u.pieceIds.includes(p.id) && turnsFreely(p) && p.angle)),
    );
    if (!turned && onlyShifted(order.map((u, i) => ({ dx: spots[i].x - u.x, dy: spots[i].y - u.y })))) spots = gridSpots(order, mid);
  }
  // Each thing moved as far as its unit's middle (a thing alone: onto it, set straight).
  const moves = new Map<string, { dx: number; dy: number; straighten: boolean }>();
  order.forEach((u, i) => {
    const move = { dx: spots[i].x - u.x, dy: spots[i].y - u.y, straighten: u.straighten };
    for (const id of [...u.stackIds, ...u.pieceIds]) moves.set(id, move);
  });
  const moved = <T extends { id: string; x: number; y: number }>(item: T, turns: boolean): T => {
    const m = moves.get(item.id);
    if (!m) return item;
    return { ...item, x: Math.round(item.x + m.dx), y: Math.round(item.y + m.dy), ...(m.straighten && turns ? { angle: 0 } : {}) };
  };
  const next: SandboxTable = {
    ...t,
    stacks: t.stacks.map((s) => moved(s, true)),
    pieces: (t.pieces ?? []).map((p) => moved(p, turnsFreely(p))),
  };
  // Other dice in the way move aside.
  return separateDice(next, (next.pieces ?? []).filter((p) => p.kind === 'die' && !moves.has(p.id)).map((p) => p.id));
}

/** How much room a copy takes up on the table (its things' boxes, from their middles). */
export function clipExtent(clip: TableClip, size: CardSize): { w: number; h: number } {
  const boxes = [
    ...clip.stacks.map((s) => ({ x: s.x, y: s.y, ...cardSizeOf(s.cards[s.cards.length - 1], size) })),
    ...clip.pieces.map((p) => ({ x: p.x, y: p.y, ...pieceSizeOf(p) })),
  ];
  if (!boxes.length) return { w: 0, h: 0 };
  // (A turned card's box is its widest either way.)
  const r = (b: { w: number; h: number }) => Math.max(b.w, b.h) / 2;
  return {
    w: Math.max(...boxes.map((b) => b.x + r(b))) - Math.min(...boxes.map((b) => b.x - r(b))),
    h: Math.max(...boxes.map((b) => b.y + r(b))) - Math.min(...boxes.map((b) => b.y - r(b))),
  };
}

/**
 * A copy put on a table `count` times, laid out in an even grid about a point (each copy as it was, none on another:
 * see gridSpots). Gives the table, and every new stack's and piece's id.
 */
export function pasteCopies(t: SandboxTable, clip: TableClip, count: number, at: { x: number; y: number }, ids: () => string, size: CardSize) {
  const extent = clipExtent(clip, size);
  const spots = gridSpots(Array.from({ length: count }, () => extent), at);
  let table = t;
  const stackIds: string[] = [];
  const pieceIds: string[] = [];
  for (const spot of spots) {
    const pasted = pasteItems(table, clip, spot, ids);
    table = pasted.table;
    stackIds.push(...pasted.stackIds);
    pieceIds.push(...pasted.pieceIds);
  }
  return { table, stackIds, pieceIds };
}

// ---- Groups: things picked out, and moved, as one ----

/** Stacks and pieces made one group (a new one, `id`), out of any they were in. Zones stay out. */
export function groupItems(t: SandboxTable, stackIds: string[], pieceIds: string[], id: string): SandboxTable {
  const stacks = t.stacks.filter((s) => stackIds.includes(s.id)).map((s) => s.id);
  const pieces = (t.pieces ?? []).filter((p) => pieceIds.includes(p.id) && !onCloth(p)).map((p) => p.id);
  if (stacks.length + pieces.length < 2) return t;
  return {
    ...t,
    stacks: t.stacks.map((s) => (stacks.includes(s.id) ? { ...s, group: id } : s)),
    pieces: (t.pieces ?? []).map((p) => (pieces.includes(p.id) ? { ...p, group: id } : p)),
  };
}

/** Stacks and pieces out of whatever group they were in (each its own again; a locked group's lock goes with it). */
export function ungroupItems(t: SandboxTable, stackIds: string[], pieceIds: string[]): SandboxTable {
  const gone = [...t.stacks.filter((s) => stackIds.includes(s.id)).map((s) => s.group), ...(t.pieces ?? []).filter((p) => pieceIds.includes(p.id)).map((p) => p.group)];
  return {
    ...lockGroups(t, gone.filter((g): g is string => !!g), false),
    stacks: t.stacks.map((s) => (stackIds.includes(s.id) && s.group ? { ...s, group: undefined } : s)),
    ...(t.pieces ? { pieces: t.pieces.map((p) => (pieceIds.includes(p.id) && p.group ? { ...p, group: undefined } : p)) } : {}),
  };
}

/** Whether a group is locked in place (see `lockedGroups`). */
export const groupLocked = (t: SandboxTable, group: string | undefined) => !!group && !!t.lockedGroups?.includes(group);

/** Whether a stack or piece is in a group (of two or more on the table). */
export const inLiveGroup = (t: SandboxTable, item: { group?: string }) => !!item.group && liveGroups(t).has(item.group);

/**
 * Whether a stack or piece stays where it is: one in a group goes as its group does (locked in place only if the
 * group is: the group's lock is the one that counts, not its own); any other, if it's locked.
 */
export function staysPut(t: SandboxTable, item: { locked?: boolean; group?: string } | undefined): boolean {
  if (!item) return false;
  return inLiveGroup(t, item) ? groupLocked(t, item.group) : !!item.locked;
}

/** Groups locked in place, or let go (each still works as itself; only moving any of them is stopped). */
export function lockGroups(t: SandboxTable, groups: string[], on: boolean): SandboxTable {
  const kept = (t.lockedGroups ?? []).filter((g) => !groups.includes(g));
  const lockedGroups = on ? [...kept, ...groups] : kept;
  return { ...t, lockedGroups: lockedGroups.length ? lockedGroups : undefined };
}

/** The groups that have two or more things on the table (one left alone is no group). */
function liveGroups(t: SandboxTable): Set<string> {
  const count = new Map<string, number>();
  for (const g of [...t.stacks.map((s) => s.group), ...(t.pieces ?? []).map((p) => p.group)]) if (g) count.set(g, (count.get(g) ?? 0) + 1);
  return new Set([...count].filter(([, n]) => n > 1).map(([g]) => g));
}

/** Picked out: these, and everything in the same groups as any of them (in the order given, the rest after). */
export function withGroups(t: SandboxTable, stackIds: string[], pieceIds: string[]): { stackIds: string[]; pieceIds: string[] } {
  const live = liveGroups(t);
  if (!live.size) return { stackIds, pieceIds };
  const groups = new Set([
    ...t.stacks.filter((s) => s.group && live.has(s.group) && stackIds.includes(s.id)).map((s) => s.group!),
    ...(t.pieces ?? []).filter((p) => p.group && live.has(p.group) && pieceIds.includes(p.id)).map((p) => p.group!),
  ]);
  if (!groups.size) return { stackIds, pieceIds };
  return {
    stackIds: [...stackIds, ...t.stacks.filter((s) => s.group && groups.has(s.group) && !stackIds.includes(s.id)).map((s) => s.id)],
    pieceIds: [...pieceIds, ...(t.pieces ?? []).filter((p) => p.group && groups.has(p.group) && !pieceIds.includes(p.id)).map((p) => p.id)],
  };
}

/**
 * The group a stack or piece is in, as its stacks' and pieces' ids, if it's in one (of two or more); and whether
 * it's locked in place (the group is: see lockGroups).
 */
export function groupMembers(t: SandboxTable, id: string): { stackIds: string[]; pieceIds: string[]; locked: boolean } | null {
  const group = t.stacks.find((s) => s.id === id)?.group ?? t.pieces?.find((p) => p.id === id)?.group;
  if (!group || !liveGroups(t).has(group)) return null;
  const stacks = t.stacks.filter((s) => s.group === group);
  const pieces = (t.pieces ?? []).filter((p) => p.group === group);
  return {
    stackIds: stacks.map((s) => s.id),
    pieceIds: pieces.map((p) => p.id),
    locked: groupLocked(t, group),
  };
}

/** A box on the table (its left, top, width and height), level with the table. */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The box round a stack or piece as it lies (turned, it's the box round its turned corners). */
function boxOf(item: { x: number; y: number; angle?: number }, w: number, h: number): Box {
  const r = ((item.angle ?? 0) * Math.PI) / 180;
  const halfW = (Math.abs(w * Math.cos(r)) + Math.abs(h * Math.sin(r))) / 2;
  const halfH = (Math.abs(w * Math.sin(r)) + Math.abs(h * Math.cos(r))) / 2;
  return { x: item.x - halfW, y: item.y - halfH, w: halfW * 2, h: halfH * 2 };
}
const unionOfBoxes = (boxes: Box[]): Box => {
  const left = Math.min(...boxes.map((b) => b.x));
  const top = Math.min(...boxes.map((b) => b.y));
  return { x: left, y: top, w: Math.max(...boxes.map((b) => b.x + b.w)) - left, h: Math.max(...boxes.map((b) => b.y + b.h)) - top };
};
const stackBox = (s: SandboxStack, size: CardSize) => {
  const { w, h } = cardSizeOf(s.cards[s.cards.length - 1], size);
  return boxOf(s, w, h);
};
const pieceBox = (p: TablePiece) => {
  const { w, h } = pieceSizeOf(p);
  return boxOf(turnsFreely(p) ? p : { x: p.x, y: p.y }, w, h);
};

/**
 * The boxes round each group wholly among these (one box for all of a group, drawn instead of each thing's own
 * outline), and the stacks and pieces they hold.
 */
export function groupBoxes(t: SandboxTable, stackIds: string[], pieceIds: string[], size: CardSize) {
  const live = liveGroups(t);
  const out: { group: string; box: Box; stackIds: string[]; pieceIds: string[] }[] = [];
  for (const group of live) {
    const stacks = t.stacks.filter((s) => s.group === group);
    const pieces = (t.pieces ?? []).filter((p) => p.group === group);
    if (!stacks.every((s) => stackIds.includes(s.id)) || !pieces.every((p) => pieceIds.includes(p.id))) continue;
    const box = unionOfBoxes([...stacks.map((s) => stackBox(s, size)), ...pieces.map(pieceBox)]);
    out.push({ group, box, stackIds: stacks.map((s) => s.id), pieceIds: pieces.map((p) => p.id) });
  }
  return out;
}

/** Whether cards can go onto a stack: not if any of its cards never stacks. */
export const stackable = (s: SandboxStack) => !s.cards.some((c) => c.solo);

/**
 * How far into a card a dropped card's middle must come to go onto it, without the grid: within this share of its
 * width and of its height, each way from its middle (its middle 60%), in its own turned frame.
 */
const STACK_REACH = 0.3;
/**
 * With the grid on: how close (table units) a dropped card's middle must come to a stack's middle. As generous as
 * it can be while cards a grid step apart (40 straight, 28 diagonally, as fanned out) still stay apart.
 */
export const GRID_STACK_REACH = 27;

/**
 * The stack a card dropped at a table point would go onto (the topmost it's over), leaving out `except`. Without the
 * grid, any it's dropped over the middle of (see STACK_REACH); with the grid on, only one it's dropped almost exactly
 * on (within `reach` table units, e.g. GRID_STACK_REACH): cards set down near each other snap and overlap instead, as
 * in Tabletop Simulator. Given `face` (which way up the dropped cards are), only a stack facing the same way: cards
 * don't stack onto ones facing the other way. Never onto cards that never stack.
 */
export function stackTargetAt(
  t: SandboxTable,
  x: number,
  y: number,
  size: CardSize,
  except?: string,
  reach?: number,
  face?: boolean,
): SandboxStack | null {
  for (let i = t.stacks.length - 1; i >= 0; i--) {
    const s = t.stacks[i];
    if (s.id === except || !stackable(s)) continue;
    if (face !== undefined && s.cards[s.cards.length - 1].faceUp !== face) continue;
    if (reach !== undefined) {
      if (Math.hypot(x - s.x, y - s.y) <= reach) return s;
      continue;
    }
    const { w, h } = cardSizeOf(s.cards[s.cards.length - 1], size);
    const p = inStack(s, x, y);
    if (Math.abs(p.x) <= w * STACK_REACH && Math.abs(p.y) <= h * STACK_REACH) return s;
  }
  return null;
}
// ---- Moving cards ----

/**
 * Where cards are taken from: the top card of a stack, one particular card in a stack, a whole stack, or a card
 * from a hand.
 */
export type Source =
  | { kind: 'top'; stackId: string }
  | { kind: 'card'; stackId: string; iid: string }
  | { kind: 'stack'; stackId: string }
  | { kind: 'hand'; hand: number; iid: string }
  /** A card out of a bag (one from a supply isn't in it: there's nothing to take). */
  | { kind: 'bag'; bagId: string; iid: string };

/** The cards a source holds (bottom first), without taking them. */
export function cardsOf(t: SandboxTable, src: Source): SandboxCard[] {
  if (src.kind === 'hand') return t.hands[src.hand].filter((c) => c.iid === src.iid);
  if (src.kind === 'bag') {
    const bag = t.pieces?.find((p) => p.id === src.bagId);
    return bag ? bagItems(bag).flatMap((i) => (i.card?.iid === src.iid ? [i.card] : [])) : [];
  }
  const s = t.stacks.find((st) => st.id === src.stackId);
  if (!s) return [];
  if (src.kind === 'card') return s.cards.filter((c) => c.iid === src.iid);
  return src.kind === 'stack' ? s.cards : s.cards.slice(-1);
}

/** The table with a source's cards taken away (an emptied stack goes too). */
export function take(t: SandboxTable, src: Source): SandboxTable {
  if (src.kind === 'hand') {
    return { ...t, hands: t.hands.map((h, i) => (i === src.hand ? h.filter((c) => c.iid !== src.iid) : h)) };
  }
  if (src.kind === 'bag') {
    const bag = t.pieces?.find((p) => p.id === src.bagId);
    return bag ? setBag(t, src.bagId, { items: bagItems(bag).filter((i) => i.card?.iid !== src.iid) }) : t;
  }
  const stacks = t.stacks.flatMap((s) => {
    if (s.id !== src.stackId) return [s];
    const left = src.kind === 'stack' ? [] : src.kind === 'card' ? s.cards.filter((c) => c.iid !== src.iid) : s.cards.slice(0, -1);
    return left.length ? [{ ...s, cards: left }] : [];
  });
  return { ...t, stacks };
}

/** Takes several sources' cards away, one after another. */
export const takeAll = (t: SandboxTable, sources: Source[]) => sources.reduce(take, t);

/**
 * Puts cards down on the table: on top of `onto` (they take its angle, and the way it faces), or as a new
 * stack lying at (x, y) at `angle`, above everything else. `id` names a new stack.
 */
export function putOnTable(
  t: SandboxTable,
  cards: SandboxCard[],
  at: { x: number; y: number; angle: number },
  id: string,
  onto?: SandboxStack | null,
): SandboxTable {
  if (!cards.length) return t;
  const target = onto && t.stacks.find((s) => s.id === onto.id);
  if (target) {
    const face = target.cards[target.cards.length - 1].faceUp;
    const merged = { ...target, cards: [...target.cards, ...cards.map((c) => ({ ...c, faceUp: face }))] };
    // The stack comes to the top, as it's just been put on.
    return { ...t, stacks: [...t.stacks.filter((s) => s.id !== target.id), merged] };
  }
  const x = Math.min(TABLE_W, Math.max(0, at.x));
  const y = Math.min(TABLE_H, Math.max(0, at.y));
  return { ...t, stacks: [...t.stacks, { id, x, y, angle: normalizeAngle(at.angle), cards }] };
}

/** Puts cards into a hand, at a position in it (or at the end). */
export function putInHand(t: SandboxTable, cards: SandboxCard[], hand: number, at?: number): SandboxTable {
  return {
    ...t,
    hands: t.hands.map((h, i) => {
      if (i !== hand) return h;
      const where = at === undefined ? h.length : Math.max(0, Math.min(h.length, at));
      return [...h.slice(0, where), ...cards, ...h.slice(where)];
    }),
  };
}

/**
 * Deals cards off the top of a stack into a player's hand: `count` of them (as many as it has, at most), one at a
 * time, so the top card comes first. They keep the way they faced. An emptied stack goes.
 */
export function dealToHand(
  t: SandboxTable,
  stackId: string,
  count: number,
  hand: number,
  how: { faceUp?: boolean; first?: boolean } = {},
): SandboxTable {
  const s = t.stacks.find((st) => st.id === stackId);
  if (!s || count < 1) return t;
  const n = Math.min(count, s.cards.length);
  // `faceUp`: turned face up on the way (as the corner Draw button gives them); otherwise as they lay.
  const dealt = s.cards.slice(-n).reverse().map((c) => (how.faceUp && !c.faceUp ? { ...c, faceUp: true } : c));
  const left = s.cards.slice(0, s.cards.length - n);
  const stacks = left.length ? t.stacks.map((st) => (st.id === stackId ? { ...st, cards: left } : st)) : t.stacks.filter((st) => st.id !== stackId);
  // `first`: in the hand's first spot, the rest moved along (as a draw puts it); otherwise after them.
  return putInHand({ ...t, stacks }, how.first ? [...dealt].reverse() : dealt, hand, how.first ? 0 : undefined);
}

/** Brings a stack to the top of the drawing order (it was just touched). */
export const raise = (t: SandboxTable, stackId: string): SandboxTable => {
  const s = t.stacks.find((st) => st.id === stackId);
  return s ? { ...t, stacks: [...t.stacks.filter((st) => st.id !== stackId), s] } : t;
};

// ---- Lasso and groups ----

/** Whether a point lies inside a shape drawn as a closed line through some points (even-odd rule). */
export function insideShape(p: { x: number; y: number }, shape: { x: number; y: number }[]): boolean {
  let inside = false;
  for (let i = 0, j = shape.length - 1; i < shape.length; j = i++) {
    const a = shape[i];
    const b = shape[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

type P = { x: number; y: number };

/** Whether two line segments cross or touch. */
function segmentsMeet(a: P, b: P, c: P, d: P): boolean {
  const side = (p: P, q: P, r: P) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  const d1 = side(c, d, a);
  const d2 = side(c, d, b);
  const d3 = side(a, b, c);
  const d4 = side(a, b, d);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) return true;
  const on = (p: P, q: P, r: P) => Math.min(p.x, q.x) <= r.x && r.x <= Math.max(p.x, q.x) && Math.min(p.y, q.y) <= r.y && r.y <= Math.max(p.y, q.y);
  return (d1 === 0 && on(c, d, a)) || (d2 === 0 && on(c, d, b)) || (d3 === 0 && on(a, b, c)) || (d4 === 0 && on(a, b, d));
}

/** A stack's four corners on the table (its top card's size, turned as it lies). */
function stackCorners(s: SandboxStack, size: CardSize): P[] {
  const { w, h } = cardSizeOf(s.cards[s.cards.length - 1], size);
  const r = (s.angle * Math.PI) / 180;
  const cos = Math.cos(r);
  const sin = Math.sin(r);
  return [
    [-w / 2, -h / 2],
    [w / 2, -h / 2],
    [w / 2, h / 2],
    [-w / 2, h / 2],
  ].map(([x, y]) => ({ x: s.x + x * cos - y * sin, y: s.y + x * sin + y * cos }));
}

/**
 * The stacks a lasso has caught: any part of the card touched by its line, or lying inside the shape it's drawn
 * (closed back to its start). Not one locked in place (as pieces: see piecesInShape).
 */
export function stacksInShape(t: SandboxTable, shape: P[], size: CardSize): string[] {
  if (!shape.length) return [];
  const line = shape.slice(1).map((p, i) => [shape[i], p] as const);
  return t.stacks
    .filter((s) => {
      if (s.locked) return false;
      const corners = stackCorners(s, size);
      const edges = corners.map((c, i) => [c, corners[(i + 1) % 4]] as const);
      if (shape.some((p) => insideShape(p, corners))) return true;
      if (shape.length >= 3 && corners.some((c) => insideShape(c, shape))) return true;
      return line.some(([a, b]) => edges.some(([c, d]) => segmentsMeet(a, b, c, d)));
    })
    .map((s) => s.id);
}

/** Moves stacks by the same amount each (a group dragged together). Locked ones (or ones in a locked group) stay put. */
export const moveStacks = (t: SandboxTable, ids: string[], by: { x: number; y: number }, place = (p: { x: number; y: number; angle: number }) => p) => {
  const moving = new Set(ids.filter((id) => !staysPut(t, t.stacks.find((s) => s.id === id))));
  const moved = t.stacks.map((s) => (moving.has(s.id) ? { ...s, ...place({ x: s.x + by.x, y: s.y + by.y, angle: s.angle }) } : s));
  // Brought to the top, as they were just touched.
  return { ...t, stacks: [...moved.filter((s) => !moving.has(s.id)), ...moved.filter((s) => moving.has(s.id))] };
};

/**
 * Gathers several stacks into one, where `top` lies (and at its turn): the others' cards first, then `top`'s, so
 * it ends up on top. Every card faces the way `top`'s top card does. The new stack is named `id`.
 */
export function gatherStacks(t: SandboxTable, ids: string[], top: string, id: string): SandboxTable {
  const lead = t.stacks.find((s) => s.id === top);
  if (!lead) return t;
  const face = lead.cards[lead.cards.length - 1].faceUp;
  const others = t.stacks.filter((s) => ids.includes(s.id) && s.id !== top);
  const cards = [...others.flatMap((s) => s.cards), ...lead.cards].map((c) => ({ ...c, faceUp: face }));
  const rest = t.stacks.filter((s) => !ids.includes(s.id) && s.id !== top);
  return { ...t, stacks: [...rest, { id, x: lead.x, y: lead.y, angle: lead.angle, cards }] };
}

/** Changes one stack. */
const updateStack = (t: SandboxTable, stackId: string, fn: (s: SandboxStack) => SandboxStack): SandboxTable => ({
  ...t,
  stacks: t.stacks.map((s) => (s.id === stackId ? fn(s) : s)),
});

/** Turns a whole stack over, like turning a real pile over: its order reverses, and every card flips. */
export const flipStack = (t: SandboxTable, stackId: string) =>
  updateStack(t, stackId, (s) => ({ ...s, cards: [...s.cards].reverse().map((c) => ({ ...c, faceUp: !c.faceUp })) }));

/** Turns a stack a quarter turn, clockwise (or by `by` degrees: −90 for counterclockwise), landing on the table's 45° steps. */
export const turnStack = (t: SandboxTable, stackId: string, by = 90) =>
  updateStack(t, stackId, (s) => ({ ...s, angle: normalizeAngle(Math.round((s.angle + by) / SNAP_STEP) * SNAP_STEP) }));

/** Moves and turns a stack (dragged), without changing its cards. */
export const placeStack = (t: SandboxTable, stackId: string, at: { x: number; y: number; angle: number }) =>
  updateStack(t, stackId, (s) => ({ ...s, x: at.x, y: at.y, angle: normalizeAngle(at.angle) }));

/** Shuffles a stack (with the random numbers given, for testing), keeping the way it faces. */
export const shuffleStack = (t: SandboxTable, stackId: string, random: () => number = Math.random) =>
  updateStack(t, stackId, (s) => ({ ...s, cards: shuffled(s.cards, random) }));

/**
 * A stack put in order, as a new deck is: the lowest `rank` on top (a deck's first card on top, then its second,
 * and so on; copies of a card together), keeping the way each card faces. Cards with no rank (not in their deck any
 * more) go to the bottom, in the order they were. The sort is stable.
 */
export const sortStack = (t: SandboxTable, stackId: string, rank: (c: SandboxCard) => number | undefined) =>
  updateStack(t, stackId, (s) => {
    const keyed = s.cards.map((c, i) => ({ c, i, r: rank(c) ?? Number.POSITIVE_INFINITY }));
    // The top of a stack is its last card: so the highest rank first.
    keyed.sort((a, b) => (a.r === b.r ? a.i - b.i : b.r - a.r));
    return { ...s, cards: keyed.map((k) => k.c) };
  });

/** Flips a card in a hand. */
export const flipInHand =(t: SandboxTable, hand: number, iid: string): SandboxTable => ({
  ...t,
  hands: t.hands.map((h, i) => (i === hand ? h.map((c) => (c.iid === iid ? { ...c, faceUp: !c.faceUp } : c)) : h)),
});

/** A copy of a list in random order (Fisher–Yates). */
export function shuffled<T>(items: T[], random: () => number = Math.random): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** The box round every card on the table (each stack as it's turned), or null with nothing on it. */
export function tableBounds(t: SandboxTable, size: CardSize): Area | null {
  // Every card, and every other thing on the table (each piece's corners, turned as it lies).
  const pieceCorners = (t.pieces ?? []).flatMap((p) => {
    const { w, h } = pieceSizeOf(p);
    const r = ((p.angle ?? 0) * Math.PI) / 180;
    return [
      [-w / 2, -h / 2],
      [w / 2, -h / 2],
      [w / 2, h / 2],
      [-w / 2, h / 2],
    ].map(([x, y]) => ({ x: p.x + x * Math.cos(r) - y * Math.sin(r), y: p.y + x * Math.sin(r) + y * Math.cos(r) }));
  });
  const points = [...t.stacks.flatMap((s) => stackCorners(s, size)), ...pieceCorners];
  if (!points.length) return null;
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

/**
 * Everything on the table (cards and pieces, locked ones too) moved together so it's in the middle of the table, as
 * it's laid out. A ready-made layout's part of the table goes with it.
 */
export function centerOnTable(t: SandboxTable, size: CardSize): SandboxTable {
  const bounds = tableBounds(t, size);
  if (!bounds) return t;
  const dx = Math.round(TABLE_W / 2 - (bounds.x + bounds.w / 2));
  const dy = Math.round(TABLE_H / 2 - (bounds.y + bounds.h / 2));
  if (!dx && !dy) return t;
  return {
    ...t,
    stacks: t.stacks.map((s) => ({ ...s, x: s.x + dx, y: s.y + dy })),
    ...(t.pieces ? { pieces: t.pieces.map((p) => ({ ...p, x: p.x + dx, y: p.y + dy })) } : {}),
    ...(t.focus ? { focus: { ...t.focus, x: t.focus.x + dx, y: t.focus.y + dy } } : {}),
  };
}

/** How close a fitted view comes in, at most: a card or two shouldn't fill the screen. */
export const FIT_MAX_ZOOM = 1.5;

/**
 * The camera upright, showing all of `bounds` (a part of the table) as big as it fits inside `space` (a part of
 * the screen), in its middle.
 */
export function fitCamera(bounds: Area, space: Area, most = FIT_MAX_ZOOM): Camera {
  const k = Math.max(MIN_ZOOM, Math.min(space.w / Math.max(1, bounds.w), space.h / Math.max(1, bounds.h), most));
  return {
    a: k,
    b: 0,
    tx: space.x + space.w / 2 - k * (bounds.x + bounds.w / 2),
    ty: space.y + space.h / 2 - k * (bounds.y + bounds.h / 2),
  };
}

// ---- Double taps that zoom (on iPad) ----

/** Zoomed in this far or more (readable close up), a double tap zooms back out to fit everything in view. */
export const ZOOMED_IN = 1.0;
/** ...or this many times as close as everything fitted in view is (for a table that fits only when zoomed in already). */
const ZOOMED_IN_BY = 1.5;
/** A double tap on the table zooms in on that spot: to this at least (or twice as far as it was), up to the most. */
const TAP_ZOOM = 1.25;
const TAP_ZOOM_MAX = 2.4;
/** How much of the room a double-tapped thing fills, and how far in that can take the camera. */
const FOCUS_FILL = 0.95;
const FOCUS_MAX_ZOOM = MAX_ZOOM;

/** The camera looking at a table point from the middle of `space` (an area of the screen), at zoom `k`, turned as it is. */
export function cameraLookingAt(c: Camera, at: { x: number; y: number }, k: number, space: Area): Camera {
  const turn = Math.atan2(c.b, c.a);
  const a = k * Math.cos(turn);
  const b = k * Math.sin(turn);
  const mid = { x: space.x + space.w / 2, y: space.y + space.h / 2 };
  return { a, b, tx: mid.x - (a * at.x - b * at.y), ty: mid.y - (b * at.x + a * at.y) };
}

/** A double tap on the table at a point: zoomed in on it, there in the middle (twice as close, or close enough to see). */
export function zoomInOn(c: Camera, at: { x: number; y: number }, space: Area): Camera {
  const k = Math.min(TAP_ZOOM_MAX, Math.max(TAP_ZOOM, cameraZoom(c) * 2));
  return cameraLookingAt(c, at, k, space);
}

/** A thing on the table (its middle, size and turn) filling the room, in the middle, the camera turned as it is. */
export function zoomOnto(c: Camera, it: { x: number; y: number; w: number; h: number; angle: number }, space: Area): Camera {
  // Its outline as seen on screen (turned with the camera).
  const seen = Math.atan2(c.b, c.a) + (it.angle * Math.PI) / 180;
  const bw = Math.abs(it.w * Math.cos(seen)) + Math.abs(it.h * Math.sin(seen));
  const bh = Math.abs(it.w * Math.sin(seen)) + Math.abs(it.h * Math.cos(seen));
  const k = Math.min(FOCUS_MAX_ZOOM, Math.max(MIN_ZOOM, FOCUS_FILL * Math.min(space.w / Math.max(1, bw), space.h / Math.max(1, bh))));
  return cameraLookingAt(c, it, k, space);
}

/** Whether two cameras show much the same (as near as makes no difference to the eye). */
export function sameView(p: Camera, q: Camera): boolean {
  return Math.abs(cameraZoom(p) / cameraZoom(q) - 1) < 0.05 && Math.hypot(p.tx - q.tx, p.ty - q.ty) < 24;
}

/**
 * What a double tap does: zoom `in` (once), or `out` to everything fitted in view. Out whenever the camera is
 * already zoomed in (close enough to read, or well past what fits everything), or still on the spot the last
 * double tap zoomed to, or already on what was tapped. So a second double tap never goes in further. A thing
 * tapped (`item`), though, is gone to wherever the camera is, unless it's already there: from one piece of art
 * zoomed onto, a double tap on the next moves on to it.
 */
export function doubleTapZoom(cam: Camera, fit: Camera, onto: Camera, last: Camera | null, item = false): 'in' | 'out' {
  if (item) return sameView(cam, onto) ? 'out' : 'in';
  const zoomedIn = cameraZoom(cam) >= Math.max(ZOOMED_IN, cameraZoom(fit) * ZOOMED_IN_BY);
  return zoomedIn || sameView(cam, onto) || (last !== null && sameView(cam, last)) ? 'out' : 'in';
}

/**
 * Brings a deck onto the table: every card (and every copy) in one shuffled, face-down stack at (x, y). `ids`
 * makes unique ids for the stack and its cards.
 */
export function addDeck(
  t: SandboxTable,
  deck: Deck,
  at: { x: number; y: number },
  ids: () => string,
  random: () => number = Math.random,
): SandboxTable {
  const cards: SandboxCard[] = deck.cards.flatMap((c) =>
    Array.from({ length: c.copies ?? 1 }, () => ({ iid: ids(), deckId: deck.id, cardId: c.id, faceUp: false })),
  );
  if (!cards.length) return t;
  return { ...t, stacks: [...t.stacks, { id: ids(), x: at.x, y: at.y, angle: 0, cards: shuffled(cards, random) }] };
}

/** The most cards a table holds (on it, in hands and in its trash): more would make it slow to move around. */
export const MAX_TABLE_CARDS = 1000;

/** How many cards a table holds: on it, in its hands and in its trash. */
export function tableCardCount(t: SandboxTable): number {
  const inBags = (t.pieces ?? []).reduce((n, p) => n + bagItems(p).filter((i) => i.card).length, 0);
  return t.stacks.reduce((n, s) => n + s.cards.length, 0) + t.hands.reduce((n, h) => n + h.length, 0) + (t.trash?.length ?? 0) + inBags;
}

/** How far apart the decks a new table starts with are laid: room for a big card with a gap. */
const START_SPACING = 4 * GRID_STEP;

/**
 * A new table's decks, each in a shuffled, face-down stack, in a row across the middle of the table (where a new
 * table's camera looks) in the order given, on the grid.
 */
export function layDecks(t: SandboxTable, decks: Deck[], ids: () => string, random: () => number = Math.random): SandboxTable {
  const left = TABLE_W / 2 - ((decks.length - 1) * START_SPACING) / 2;
  return decks.reduce((tb, deck, i) => {
    const x = Math.round((left + i * START_SPACING) / GRID_STEP) * GRID_STEP;
    return addDeck(tb, deck, { x, y: TABLE_H / 2 }, ids, random);
  }, t);
}

/** Where the Solitaire example's columns start (the first's middle), and how far apart they are, on the grid. */
const SOLITAIRE_LEFT = 1440;
const SOLITAIRE_TOP = 1000;
const SOLITAIRE_COLUMN = 3 * GRID_STEP;

/**
 * A deck (a 52-card one) laid out for Klondike solitaire, on the grid: the stock face down at the top left, room
 * for the waste and the four foundations along the top, and below them seven columns of one to seven cards,
 * fanned down a grid step at a time (each card its own stack, so all show), the last of each face up. Snapping
 * is on, so cards played onto a column drop into place a step below its last card.
 */
export function solitaire(t: SandboxTable, deck: Deck, ids: () => string, random: () => number = Math.random): SandboxTable {
  const cards = shuffled(
    deck.cards.map((c) => ({ iid: ids(), deckId: deck.id, cardId: c.id, faceUp: false })),
    random,
  );
  const stacks: SandboxStack[] = [];
  let next = 0;
  for (let col = 0; col < 7; col++) {
    for (let row = 0; row <= col && next < cards.length; row++) {
      const card = { ...cards[next++], faceUp: row === col };
      const x = SOLITAIRE_LEFT + col * SOLITAIRE_COLUMN;
      stacks.push({ id: ids(), x, y: SOLITAIRE_TOP + 5 * GRID_STEP + row * GRID_STEP, angle: 0, cards: [card] });
    }
  }
  const stock = cards.slice(next);
  if (stock.length) stacks.unshift({ id: ids(), x: SOLITAIRE_LEFT, y: SOLITAIRE_TOP, angle: 0, cards: stock });
  // In view: the top row, and the columns with room to grow down (to a king's run on the longest).
  const margin = GRID_STEP / 2;
  const focus = {
    x: SOLITAIRE_LEFT - CARD_W / 2 - margin,
    y: SOLITAIRE_TOP - 70 - margin,
    w: 6 * SOLITAIRE_COLUMN + CARD_W + 2 * margin,
    h: 5 * GRID_STEP + 18 * GRID_STEP + 140 + 2 * margin,
  };
  return { ...t, stacks, snapToGrid: true, focus };
}

/** How many cards the Playground's market zone has laid out, face up, in a row. */
const MARKET_CARDS = 4;

/** The chess set's pictures (see chessArt.ts): the board's, and each piece's, by its side and name. */
export type ChessPicture = 'board' | `${'white' | 'black'}-${'king' | 'queen' | 'rook' | 'bishop' | 'knight' | 'pawn'}`;
/** Each of the chess set's pictures, saved (a saved picture's path), with its size in pixels. */
export type ChessArt = Record<ChessPicture, { image: string; w: number; h: number }>;
/** The Playground's own art, saved (see playgroundArt.ts): its chess set, and its custom d6's faces and their colors. */
export interface PlaygroundArt {
  /** Which pictures these are (see playgroundArt.ts): ones saved before it changed are made again. */
  version?: number;
  chess: ChessArt;
  dieFaces: string[];
  dieColors: string[];
}

/** How big a square of the Playground's chessboard is (table units): a square of the table's grid, at its large size. */
const CHESS_SQUARE = GRID_SIZES.large;
/** Where the board's squares are in its picture (pixels, measured from assets/chess/board.png): the first's corner, and their size. */
const CHESS_GRID = { left: 89, top: 95.5, square: 116.5 };
/** A side's back row, left to right as white sees it. */
const BACK_ROW = ['rook', 'knight', 'bishop', 'queen', 'king', 'bishop', 'knight', 'rook'] as const;

/**
 * A chess set, as custom art: the board (locked, so a drag on it moves the table, not it), and every piece on its
 * square ready to play, white nearest. The pieces' pictures are all one size, each standing on its frame's bottom
 * edge, so on their squares' middles their bottoms are in line; the frame (the king) nine tenths of a square tall.
 * Its middle near `near`, moved to where its squares are the table's grid's (at its large size, each piece on
 * the middle of one, where snapping would put it).
 */
function chessSet(art: ChessArt, near: { x: number; y: number }, ids: () => string): TablePiece[] {
  const board = art.board;
  const k = CHESS_SQUARE / CHESS_GRID.square;
  // Its first square's corner on a crossing of the grid's lines, near where it's wanted.
  const corner = {
    x: Math.round((near.x - 4 * CHESS_SQUARE) / CHESS_SQUARE) * CHESS_SQUARE,
    y: Math.round((near.y - 4 * CHESS_SQUARE) / CHESS_SQUARE) * CHESS_SQUARE,
  };
  const mid = { x: corner.x + (board.w / 2 - CHESS_GRID.left) * k, y: corner.y + (board.h / 2 - CHESS_GRID.top) * k };
  const k2 = (CHESS_SQUARE * 0.9) / Math.max(art['white-king'].h, art['black-king'].h);
  const drawn = (picture: { image: string; w: number; h: number }, at: { x: number; y: number }, scale: number): TablePiece => ({
    id: ids(),
    kind: 'art',
    x: Math.round(at.x),
    y: Math.round(at.y),
    value: 0,
    image: picture.image,
    w: Math.round(picture.w * scale),
    h: Math.round(picture.h * scale),
  });
  // A square's middle (`col` from the left, `row` from the top), on the table.
  const square = (col: number, row: number) => ({
    x: mid.x + (CHESS_GRID.left + (col + 0.5) * CHESS_GRID.square - board.w / 2) * k,
    y: mid.y + (CHESS_GRID.top + (row + 0.5) * CHESS_GRID.square - board.h / 2) * k,
  });
  const pieces: TablePiece[] = [];
  for (const [side, back, front] of [['black', 0, 1], ['white', 7, 6]] as const) {
    BACK_ROW.forEach((name, col) => pieces.push(drawn(art[`${side}-${name}`], square(col, back), k2)));
    for (let col = 0; col < 8; col++) pieces.push(drawn(art[`${side}-pawn`], square(col, front), k2));
  }
  return [{ ...drawn(board, mid, k), locked: true }, ...pieces];
}

/**
 * The Playground example: every component laid out as a little board game, to show what a table can do (its
 * custom pieces can be changed there without Pro, to try it: see isPlayground). In rows, top to bottom: its name; a
 * track, with two players' pieces at its start; the cards (the deck in a card spot, a zone beside it for a discard
 * pile, and a market zone lining up four cards dealt face up from it), with a score pad beside them; a bag of cubes,
 * an endless supply of discs, a counter, a timer, the first-player marker and a spinner; dice and a coin (and,
 * given its art, a d6 with faces of its own); a line of words saying how to begin; and under it all, given its art,
 * a chess set (see chessSet). Its cards are the Playing Cards example's (shuffled), if it's there.
 */
export function playground(
  t: SandboxTable,
  deck: Deck | undefined,
  ids: () => string,
  random: () => number = Math.random,
  art?: PlaygroundArt,
): SandboxTable {
  const chess = art?.chess;
  // How far it all reaches round its own middle (to the chessboard's foot, with its chess set), so all of it lies
  // in the middle of the table.
  const reach = { left: -580, right: 600, top: -480, bottom: chess ? CHESS_Y + Math.round((chess.board.h * CHESS_SQUARE) / CHESS_GRID.square / 2) + 60 : 470 };
  const cx = Math.round(TABLE_W / 2 - (reach.left + reach.right) / 2);
  const cy = Math.round(TABLE_H / 2 - (reach.top + reach.bottom) / 2);
  const at = (dx: number, dy: number) => ({ x: cx + dx, y: cy + dy });
  const piece = (kind: PieceKind, dx: number, dy: number, more: Partial<TablePiece> = {}): TablePiece => ({ ...newPiece(kind, ids(), at(dx, dy)), ...more });
  const cube = (color: string) => ({ piece: { ...newPiece('meeple', ids(), { x: 0, y: 0 }, 6, 'cube'), color } });
  const cubes = ids();
  const discs = ids();
  // The cards' row: the deck, the discard pile, and the market (room for its cards in a row, a little between).
  const cardsY = -120;
  const step = CARD_W + 12;
  const market = { x: 40, w: MARKET_CARDS * step + 24, h: Math.round((CARD_W * 88.9) / 63.5) + 36 };
  let table: SandboxTable = {
    ...t,
    // The large grid, snapping on: the chess set's pieces sit on its squares (see chessSet).
    ...(chess ? { gridStep: GRID_SIZES.large, snapToGrid: true } : {}),
    pieces: [
      piece('spot', -500, cardsY, { label: 'Draw' }),
      piece('zone', -340, cardsY, { label: 'Discard', look: 'dashed', w: 150, h: 200 }),
      piece('zone', market.x, cardsY, { label: 'Market', w: market.w, h: market.h }),
      piece('text', 0, -430, { label: 'Playground', scale: 1.5 }),
      piece('track', 0, -330, { spaces: 10, first: 1 }),
      piece('meeple', -280, -330, { color: PIECE_COLORS.Red }),
      piece('meeple', -330, -330, { shape: 'pawn', color: PIECE_COLORS.Blue }),
      piece('score', 470, cardsY),
      { ...piece('bag', -500, 110), id: cubes },
      { ...piece('bag', -390, 110, { color: PIECE_COLORS.Black }), id: discs },
      piece('counter', -210, 110, { label: 'Life' }),
      piece('timer', -10, 110),
      piece('marker', 130, 110),
      piece('spinner', 290, 110),
      piece('die', -120, 280, { value: 3 }),
      piece('die', -45, 280, { value: 5 }),
      piece('die', 40, 280, { sides: 20, value: 20 }),
      piece('coin', 130, 280),
      // A d6 of its own: a picture on each face, the die the color of the stone they're on.
      ...(art ? [piece('die', 215, 280, { value: 1, faces: art.dieFaces, faceColors: art.dieColors })] : []),
      piece('text', 0, 420, { label: 'Tap, hold or drag anything to try it.' }),
    ],
  };
  table = putInBag(table, cubes, [PIECE_COLORS.Red, PIECE_COLORS.Blue, PIECE_COLORS.Green, PIECE_COLORS.Yellow, PIECE_COLORS.Red, PIECE_COLORS.Blue].map(cube));
  table = putInBag(table, discs, [{ piece: { ...newPiece('meeple', ids(), { x: 0, y: 0 }, 6, 'disc'), color: PIECE_COLORS.Gold } }], true);
  if (deck?.cards.length) {
    const cards = shuffled(
      deck.cards.flatMap((c) => Array.from({ length: c.copies ?? 1 }, () => ({ iid: ids(), deckId: deck.id, cardId: c.id, faceUp: false }))),
      random,
    );
    // The first few dealt face up into the market, each in its place; the rest face down in the card spot.
    const dealt = cards.slice(0, MARKET_CARDS).map((card, i): SandboxStack => {
      const spot = at(market.x + (i - (MARKET_CARDS - 1) / 2) * step, cardsY);
      return { id: ids(), x: Math.round(spot.x), y: spot.y, angle: 0, cards: [{ ...card, faceUp: true }] };
    });
    const rest = cards.slice(MARKET_CARDS);
    table = { ...table, stacks: [...(rest.length ? [{ id: ids(), ...at(-500, cardsY), angle: 0, cards: rest }] : []), ...dealt] };
  }
  // The chess set, under the rest (custom art: after the rest, so it lies over the zones; it's nowhere near them).
  if (chess) table = { ...table, pieces: [...(table.pieces ?? []), ...chessSet(chess, at(0, CHESS_Y), ids)] };
  // In view: all of it, with a little room round (the chess set too, if it's there).
  return { ...table, focus: { x: cx + reach.left, y: cy + reach.top, w: reach.right - reach.left, h: reach.bottom - reach.top } };
}

/** How far below the Playground's middle its chessboard's middle is (table units): under the rest, a little apart. */
const CHESS_Y = 820;

/**
 * The Playground's layout: raised each time it changes (2: the card spot and the score pad; 3: laid out in rows,
 * with a market zone; 4: a chess set of custom art; 5: a custom d6; 6: all of it in the middle of the table; 7: the
 * chess set on the large grid; 8: its pieces' bottoms in line), so a Playground made before is laid out again, once.
 */
export const PLAYGROUND_VERSION = 8;

/** The table with only the cards that pass keep (on the table, in the hands and in the trash; empty stacks go). */
export function keepCards(t: SandboxTable, keep: (c: SandboxCard) => boolean): SandboxTable {
  const stacks = t.stacks.map((s) => ({ ...s, cards: s.cards.filter(keep) })).filter((s) => s.cards.length);
  return { ...t, stacks, hands: t.hands.map((h) => h.filter(keep)), trash: (t.trash ?? []).filter(keep) };
}

/**
 * Brings some of a deck's cards onto the table: the ones chosen (every copy of each), in the deck's order, in one
 * face-up stack at (x, y) (chosen, they're meant to be seen). `ids` makes unique ids for the stack and its cards.
 */
export function addCards(
  t: SandboxTable,
  deck: Deck,
  cardIds: string[],
  at: { x: number; y: number },
  ids: () => string,
): SandboxTable {
  const chosen = new Set(cardIds);
  const cards: SandboxCard[] = deck.cards
    .filter((c) => chosen.has(c.id))
    .flatMap((c) => Array.from({ length: c.copies ?? 1 }, () => ({ iid: ids(), deckId: deck.id, cardId: c.id, faceUp: true, single: true })));
  if (!cards.length) return t;
  // Bottom first: the deck's first card ends up on top, as at the top of a deck.
  return { ...t, stacks: [...t.stacks, { id: ids(), x: at.x, y: at.y, angle: 0, cards: cards.reverse() }] };
}

/** The table without any cards from decks that no longer exist (or cards since removed from their deck). */
export function prune(t: SandboxTable, decks: Deck[]): SandboxTable {
  const known = new Set(decks.flatMap((d) => d.cards.map((c) => `${d.id}:${c.id}`)));
  const keep = (c: SandboxCard) => known.has(`${c.deckId}:${c.cardId}`);
  const stacks = t.stacks.map((s) => ({ ...s, cards: s.cards.filter(keep) })).filter((s) => s.cards.length);
  const hands = t.hands.map((h) => h.filter(keep));
  const trash = (t.trash ?? []).filter(keep);
  // Cards in bags too.
  const keepItem = (i: BagItem) => !i.card || keep(i.card);
  const pieces = t.pieces?.map((p) => {
    const items = bagItems(p);
    const supplyGone = p.supply && !keepItem(p.supply);
    return items.every(keepItem) && !supplyGone ? p : { ...p, cards: undefined, items: items.filter(keepItem), ...(supplyGone ? { supply: undefined } : {}) };
  });
  const same =
    stacks.length === t.stacks.length &&
    stacks.every((s, i) => s.cards.length === t.stacks[i].cards.length) &&
    hands.every((h, i) => h.length === t.hands[i].length) &&
    trash.length === (t.trash ?? []).length &&
    (pieces ?? []).every((p, i) => p === t.pieces![i]);
  return same ? t : { ...t, stacks, hands, ...(t.trash ? { trash } : {}), ...(pieces ? { pieces } : {}) };
}

/**
 * Moves and turns stacks together (a group dragged, and twisted): each turned `angle` degrees about `pivot` (a
 * table point), then moved `by`, its own turn changing to match. `place` settles each (e.g. onto the grid). Locked
 * ones stay put.
 */
export function rotateStacks(
  t: SandboxTable,
  ids: string[],
  pivot: { x: number; y: number },
  angle: number,
  by: { x: number; y: number },
  place = (p: { x: number; y: number; angle: number }) => p,
): SandboxTable {
  const r = (angle * Math.PI) / 180;
  const cos = Math.cos(r);
  const sin = Math.sin(r);
  const moving = new Set(ids.filter((id) => !staysPut(t, t.stacks.find((s) => s.id === id))));
  const moved = t.stacks.map((s) => {
    if (!moving.has(s.id)) return s;
    const dx = s.x - pivot.x;
    const dy = s.y - pivot.y;
    const at = place({ x: pivot.x + dx * cos - dy * sin + by.x, y: pivot.y + dx * sin + dy * cos + by.y, angle: normalizeAngle(s.angle + angle) });
    return { ...s, ...at, angle: normalizeAngle(at.angle) };
  });
  return { ...t, stacks: [...moved.filter((s) => !moving.has(s.id)), ...moved.filter((s) => moving.has(s.id))] };
}

/**
 * Pieces moved and turned with a group (as rotateStacks does stacks): each carried round `pivot` by `angle` degrees,
 * then moved `by`. Those that turn to any angle (custom art, dice: see turnsFreely) turn with it; the rest stay
 * upright. Locked ones stay put.
 */
export function rotatePieces(t: SandboxTable, ids: string[], pivot: { x: number; y: number }, angle: number, by: { x: number; y: number }): SandboxTable {
  if (!angle) return movePieces(t, ids, by);
  const r = (angle * Math.PI) / 180;
  const cos = Math.cos(r);
  const sin = Math.sin(r);
  const pieces = (t.pieces ?? []).map((p) => {
    if (!ids.includes(p.id) || staysPut(t, p)) return p;
    const dx = p.x - pivot.x;
    const dy = p.y - pivot.y;
    return {
      ...p,
      x: Math.round(pivot.x + dx * cos - dy * sin + by.x),
      y: Math.round(pivot.y + dx * sin + dy * cos + by.y),
      ...(turnsFreely(p) ? { angle: normalizeAngle((p.angle ?? 0) + angle) } : {}),
    };
  });
  return separateDice({ ...t, pieces }, ids);
}

/**
 * Spreads a stack out, each card its own stack a `step` apart (a grid step: as close as the grid lets cards sit),
 * down the table or across it, from where the stack lay: its bottom card there, its top card furthest along and on
 * top, so every card shows. They keep the stack's turn. `ids` names the new stacks.
 */
export function fanStack(t: SandboxTable, stackId: string, direction: 'down' | 'across', ids: () => string, step = GRID_STEP): SandboxTable {
  const s = t.stacks.find((st) => st.id === stackId);
  if (!s || s.cards.length < 2) return t;
  // The whole fan on the table: near its edge, it starts back far enough to fit (a step apart, whole steps back so
  // it stays on the grid); one too long for the table is squeezed to fit it.
  const across = direction === 'across';
  const length = across ? TABLE_W : TABLE_H;
  const from = across ? s.x : s.y;
  const gap = Math.min(step, length / (s.cards.length - 1));
  const span = gap * (s.cards.length - 1);
  const start = from + span <= length ? from : Math.max(0, from - Math.ceil((from + span - length) / gap) * gap);
  const fanned = s.cards.map((card, i) => ({
    id: ids(),
    x: across ? start + i * gap : s.x,
    y: across ? s.y : start + i * gap,
    angle: s.angle,
    cards: [card],
  }));
  return { ...t, stacks: [...t.stacks.filter((st) => st.id !== stackId), ...fanned] };
}

/** How close (table units) a flipped card must lie to a stack under it to join it: almost exactly on it. */
export const SETTLE_REACH = GRID_STACK_REACH;

/**
 * A stack just turned over joins the stack it lies on (one drawn below it, its middle within `reach`) if they now
 * face the same way, going on top of it, as if it had been put down there. Otherwise the table as it is.
 */
export function settleOnto(t: SandboxTable, stackId: string, reach = SETTLE_REACH): SandboxTable {
  const at = t.stacks.findIndex((s) => s.id === stackId);
  const s = t.stacks[at];
  if (!s || !stackable(s)) return t;
  const face = s.cards[s.cards.length - 1].faceUp;
  for (let i = at - 1; i >= 0; i--) {
    const under = t.stacks[i];
    if (Math.hypot(under.x - s.x, under.y - s.y) > reach) continue;
    // The one right under it decides: facing the other way (or never stacking), it stays apart.
    if (!stackable(under) || under.cards[under.cards.length - 1].faceUp !== face) return t;
    const merged = { ...under, cards: [...under.cards, ...s.cards] };
    return { ...t, stacks: [...t.stacks.filter((st) => st.id !== under.id && st.id !== stackId), merged] };
  }
  return t;
}

/** Whether two stacks' cards overlap on the table (near enough: the boxes round them, as turned, meet). */
function overlapping(a: SandboxStack, b: SandboxStack, size: CardSize): boolean {
  const box = (s: SandboxStack) => {
    const c = stackCorners(s, size);
    return { l: Math.min(...c.map((p) => p.x)), r: Math.max(...c.map((p) => p.x)), t: Math.min(...c.map((p) => p.y)), b: Math.max(...c.map((p) => p.y)) };
  };
  const p = box(a);
  const q = box(b);
  return p.l < q.r && q.l < p.r && p.t < q.b && q.t < p.b;
}

/**
 * Moves a stack among the layers of cards it lies with: to the very back or front, or down or up past the next
 * stack it overlaps (so each step shows). Unchanged if there's nothing that way to pass.
 */
export function moveLayer(t: SandboxTable, stackId: string, to: 'back' | 'down' | 'up' | 'front', size: CardSize): SandboxTable {
  const at = t.stacks.findIndex((s) => s.id === stackId);
  if (at < 0) return t;
  const s = t.stacks[at];
  const rest = t.stacks.filter((x) => x.id !== stackId);
  let place: number;
  if (to === 'back') place = 0;
  else if (to === 'front') place = rest.length;
  else if (to === 'down') {
    // Just below the nearest stack under it that it overlaps.
    let k = at - 1;
    while (k >= 0 && !overlapping(t.stacks[k], s, size)) k--;
    if (k < 0) return t;
    place = k;
  } else {
    // Just above the nearest stack over it that it overlaps.
    let k = at + 1;
    while (k < t.stacks.length && !overlapping(t.stacks[k], s, size)) k++;
    if (k >= t.stacks.length) return t;
    place = k;
  }
  const stacks = [...rest.slice(0, place), s, ...rest.slice(place)];
  return stacks.every((x, i) => x === t.stacks[i]) ? t : { ...t, stacks };
}

/** Changes one stack's settings (locked, say). */
export const setStack = (t: SandboxTable, stackId: string, changes: Partial<Pick<SandboxStack, 'locked'>>) =>
  updateStack(t, stackId, (s) => ({ ...s, ...changes }));

/** Marks every card of a stack as never stacking (or stacking again). */
export const setSolo = (t: SandboxTable, stackId: string, solo: boolean) =>
  updateStack(t, stackId, (s) => ({ ...s, cards: s.cards.map(({ solo: _old, ...c }) => (solo ? { ...c, solo: true } : c)) }));

/**
 * Moves cards within a stack, as a search shows them (top first): those at places `picked` (in the order picked)
 * go together, as a block starting at place `to`.
 */
export function reorderStack(t: SandboxTable, stackId: string, picked: number[], to: number): SandboxTable {
  return updateStack(t, stackId, (s) => {
    const topFirst = [...s.cards].reverse();
    const moving = picked.map((i) => topFirst[i]).filter((c): c is SandboxCard => !!c);
    const rest = topFirst.filter((c) => !moving.includes(c));
    const at = Math.max(0, Math.min(rest.length, to));
    return { ...s, cards: [...rest.slice(0, at), ...moving, ...rest.slice(at)].reverse() };
  });
}

/** Cards into the table's trash (to be put back, or gathered up again). */
export const trashCards = (t: SandboxTable, cards: SandboxCard[]): SandboxTable => (cards.length ? { ...t, trash: [...(t.trash ?? []), ...cards] } : t);

/** Takes stacks off the table, into its trash. */
export const removeStacks = (t: SandboxTable, ids: string[]): SandboxTable =>
  trashCards(
    { ...t, stacks: t.stacks.filter((s) => !ids.includes(s.id)) },
    t.stacks.filter((s) => ids.includes(s.id)).flatMap((s) => s.cards),
  );

/** Takes cards out of the trash (by instance), e.g. to put them back on the table. */
export const takeFromTrash = (t: SandboxTable, iids: string[]): SandboxTable => ({ ...t, trash: (t.trash ?? []).filter((c) => !iids.includes(c.iid)) });

/**
 * Tidies the table: every stack turned to the nearest 45° and moved onto the grid, and every loose piece moved onto
 * it too (dice back to 0, as cards are straight; cloth zones, card spots and custom art stay where they are). Locked ones stay put. Two
 * never share a spot (which would look like one thing): one whose spot is taken goes to the nearest free one. A
 * group moves as one, keeping its layout.
 */
export function tidyTable(t: SandboxTable, step = GRID_STEP): SandboxTable {
  const key = (p: { x: number; y: number }) => `${Math.round(p.x)},${Math.round(p.y)}`;
  // Things that stay put keep their spots.
  const taken = new Set([...t.stacks.filter((s) => staysPut(t, s)), ...(t.pieces ?? []).filter((p) => staysPut(t, p))].map(key));
  const settle = (item: { x: number; y: number }) => {
    let at = snapToGrid({ ...item, angle: 0 }, step);
    if (taken.has(key(at))) {
      // The nearest free grid spot: crossings and square middles round it, nearest first.
      const spots: { x: number; y: number }[] = [];
      for (let i = -6; i <= 6; i++) {
        for (let j = -6; j <= 6; j++) {
          spots.push({ x: at.x + i * step, y: at.y + j * step }, { x: at.x + (i + 0.5) * step, y: at.y + (j + 0.5) * step });
        }
      }
      const inside = (p: { x: number; y: number }) => p.x >= 0 && p.y >= 0 && p.x <= TABLE_W && p.y <= TABLE_H;
      const free = spots
        .filter((p) => inside(p) && !taken.has(key(p)))
        .sort((a, b) => Math.hypot(a.x - item.x, a.y - item.y) - Math.hypot(b.x - item.x, b.y - item.y))[0];
      if (free) at = { ...free, angle: 0 };
    }
    taken.add(key(at));
    return at;
  };
  // A group is tidied as one: its first thing settled on the grid, the rest moved by the same amount and left turned
  // as they were, so the layout inside it stays. One holding custom art or a cloth zone stays put, as they do.
  const live = liveGroups(t);
  const fixed = new Set((t.pieces ?? []).filter((p) => p.group && (onCloth(p) || p.kind === 'art')).map((p) => p.group!));
  const groupOf = (item: { group?: string }) => (item.group && live.has(item.group) ? item.group : undefined);
  const shifts = new Map<string, { x: number; y: number }>();
  const shifted = <T extends { x: number; y: number }>(g: string, item: T): T => {
    let by = shifts.get(g);
    if (by) taken.add(key({ x: item.x + by.x, y: item.y + by.y }));
    else {
      const at = settle(item);
      by = { x: at.x - item.x, y: at.y - item.y };
      shifts.set(g, by);
    }
    return { ...item, x: item.x + by.x, y: item.y + by.y };
  };
  const stacks = t.stacks.map((s) => {
    if (staysPut(t, s)) return s;
    const g = groupOf(s);
    if (g) return fixed.has(g) ? s : shifted(g, s);
    const angle = normalizeAngle(Math.round(s.angle / SNAP_STEP) * SNAP_STEP);
    return { ...s, ...settle(s), angle };
  });
  const pieces = (t.pieces ?? []).map((p) => {
    if (onCloth(p) || p.kind === 'art' || staysPut(t, p)) return p;
    const g = groupOf(p);
    if (g) return fixed.has(g) ? p : shifted(g, p);
    const at = settle(p);
    if (p.kind !== 'die') return { ...p, x: at.x, y: at.y };
    return { ...p, x: at.x, y: at.y, angle: 0 };
  });
  return { ...t, stacks, ...(t.pieces ? { pieces } : {}) };
}

/**
 * How many whole sets of a deck some cards make: the most any one card asks for (two of a card the deck has once
 * means two decks' worth were brought on). At least one.
 */
export function setsOfDeck(deck: Deck, cards: SandboxCard[]): number {
  const counts = new Map<string, number>();
  for (const c of cards) if (c.deckId === deck.id) counts.set(c.cardId, (counts.get(c.cardId) ?? 0) + 1);
  return Math.max(1, ...deck.cards.map((c) => Math.ceil((counts.get(c.id) ?? 0) / (c.copies ?? 1))));
}

/**
 * Gathers the table up by deck, for a new game: every deck with a card anywhere on it (the table, a hand or the
 * trash) back as complete decks (every card and copy, as the deck is now; as many of them as were brought on, see
 * setsOfDeck), each shuffled and face down, in a row from `at` a card and a half apart (`place` settles each spot,
 * e.g. onto the grid). Cards brought on one by one (`single`) come back as singles instead: each deck's fanned out
 * face up, a `step` apart, in a row below. Hands and trash are emptied.
 */
export function gatherDecks(
  t: SandboxTable,
  decks: Deck[],
  at: { x: number; y: number },
  ids: () => string,
  random: () => number = Math.random,
  place = (p: { x: number; y: number; angle: number }) => p,
  step = GRID_STEP,
): SandboxTable {
  const all = [...t.stacks.flatMap((s) => s.cards), ...t.hands.flat(), ...(t.trash ?? [])];
  const whole = all.filter((c) => !c.single);
  const used: string[] = [];
  for (const c of all) if (!used.includes(c.deckId)) used.push(c.deckId);
  const known = used.map((id) => decks.find((d) => d.id === id)).filter((d): d is Deck => !!d && d.cards.length > 0);
  // Whole decks, as many of each as were brought on, in a row.
  const sets = known.flatMap((deck) => (whole.some((c) => c.deckId === deck.id) ? Array.from({ length: setsOfDeck(deck, whole) }, () => deck) : []));
  const empty: SandboxTable = { ...t, stacks: [], hands: t.hands.map(() => []), trash: [] };
  let table = sets.reduce((tb, deck, i) => {
    const spot = place({ x: at.x + i * CARD_W * 1.5, y: at.y, angle: 0 });
    return addDeck(tb, deck, { x: spot.x, y: spot.y }, ids, random);
  }, empty);
  // Cards brought on one by one: by deck, each deck's fanned out face up across a row below (in the deck's order).
  let row = sets.length ? 1 : 0;
  for (const deck of known) {
    const singles = all
      .filter((c) => c.single && c.deckId === deck.id)
      .sort((a, b) => deck.cards.findIndex((k) => k.id === a.cardId) - deck.cards.findIndex((k) => k.id === b.cardId));
    if (!singles.length) continue;
    const y = at.y + row * CARD_W * 1.8;
    singles.forEach((c, i) => {
      const spot = place({ x: at.x + i * step, y, angle: 0 });
      table = { ...table, stacks: [...table.stacks, { id: ids(), x: spot.x, y: spot.y, angle: 0, cards: [{ ...c, faceUp: true }] }] };
    });
    row++;
  }
  return table;
}