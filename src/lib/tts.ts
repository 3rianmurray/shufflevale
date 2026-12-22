// Tabletop Simulator tables (a mod's or a save's .json), read into a Shufflevale file: its decks (cut from their
// card sheets), and one table laid out as it was, with its tokens and boards as custom art, its dice, its bags, and a
// playing piece standing in for each 3D model. Only the working out is here (it's pure, to be tested); getting and
// cutting the pictures is in ttsImport.ts.
//
// TTS's space: x to the right, z away from the player at the bottom (White), y up. A thing at rotation 180 about y
// faces that player (reads the right way up); one at 180 about z lies face down.
import { cellRects } from './spriteSheet.ts';
import { PIECE_COLORS, PIECE_SIZE, TABLE_H, TABLE_W, UNITS_PER_MM } from './sandbox.ts';
import type { CropRect } from './images';

/** A TTS object, as saved (only what's read here). */
export interface TtsObject {
  Name?: string;
  Nickname?: string;
  Transform?: { posX?: number; posY?: number; posZ?: number; rotX?: number; rotY?: number; rotZ?: number; scaleX?: number; scaleZ?: number };
  ColorDiffuse?: { r?: number; g?: number; b?: number };
  Locked?: boolean;
  CardID?: number;
  DeckIDs?: number[];
  SidewaysCard?: boolean;
  CustomDeck?: Record<string, TtsSheet>;
  CustomImage?: { ImageURL?: string; ImageSecondaryURL?: string };
  CustomMesh?: { MeshURL?: string; DiffuseURL?: string };
  RotationValues?: { Value?: number | string; Rotation?: { x?: number; y?: number; z?: number } }[];
  Value?: number;
  Text?: { Text?: string };
  ContainedObjects?: TtsObject[];
}

/** A sheet of card faces (and their back, or a sheet of backs), as a deck's `CustomDeck` has it. */
export interface TtsSheet {
  FaceURL?: string;
  BackURL?: string;
  NumWidth?: number;
  NumHeight?: number;
  UniqueBack?: boolean;
}

/** A TTS table file, as saved (only what's read here). */
export interface TtsSave {
  SaveName?: string;
  Table?: string;
  TableURL?: string;
  ObjectStates?: TtsObject[];
  /** Places on the table things snap to (where cards are put, mostly). */
  SnapPoints?: { Position?: { x?: number; y?: number; z?: number } }[];
}

/** Whether some JSON (parsed) is a TTS table. */
export const isTtsSave = (v: unknown): v is TtsSave =>
  typeof v === 'object' && v !== null && Array.isArray((v as TtsSave).ObjectStates) && ('SaveName' in v || 'TableURL' in v || 'VersionNumber' in v);

/** Whether the start of a file looks like a TTS table (its first keys). */
export const looksLikeTts = (head: string) => /^\s*\{\s*"(SaveName|GameMode|Date|VersionNumber)"\s*:/.test(head);

// ---- Sizes, in TTS's units ----

/** A card's long side at scale 1 (its short side's by its picture: a standard card's is 2.18). */
const TTS_CARD_LONG = 3.05;
/** A token's (or tile's, or standee's) longest side at scale 1: an estimate (TTS has no documented size). */
const TTS_TOKEN = 3;
/** A die's side, and a bag's width, at scale 1. */
const TTS_DIE = 1;
const TTS_BAG = 2;
/** TTS's own cardboard figure's base, across, at scale 1 (an estimate). */
const TTS_FIGURINE_BASE = 1.2;
/** The custom table's top, which its picture (the board) is stretched over. */
const TTS_TABLE = { w: 88, h: 52 };
/** A card's long side in Shufflevale (a standard card's height), in table units. */
const CARD_LONG = 88.9 * UNITS_PER_MM;
/** How much of the table the layout may take up at most. */
const FILL = 0.92;
/** The most different pictures a table can need. */
export const MAX_TTS_PICTURES = 400;
/** The most snap points brought in as card spots, and a card spot's room round its card (as SPOT_ROOM in sandbox.ts). */
const MAX_SPOTS = 200;
const SPOT_ROOM = 8;

// ---- Pictures ----

/**
 * A picture the table needs: a whole one, one cell of a sheet (numbered across rows), or the figure on a cardboard
 * standee's picture (the part its model's upright faces show: see standeeOf).
 */
export type TtsPicture = { url: string } | { url: string; columns: number; rows: number; cell: number } | { url: string; mesh: string };

/** A picture's key (as in a Shufflevale file's `images`). */
export const pictureKey = (p: TtsPicture) => ('cell' in p ? `c:${p.url}#${p.columns}x${p.rows}#${p.cell}` : 'mesh' in p ? `f:${p.url}#${p.mesh}` : `u:${p.url}`);

/** A picture's size, and for a standee's figure, its base's width (TTS units at scale 1). */
export type TtsPixels = { w: number; h: number; base?: number };

/**
 * Where a link's picture can be had now: Steam's old address for pictures has a certificate that no longer matches
 * it, so it's sent to Steam's current one; anything else over https (a phone won't fetch plain http).
 */
export function ttsUrl(url: string): string {
  return url
    .trim()
    .replace(/^https?:\/\/cloud-3\.steamusercontent\.com\//i, 'https://images.steamusercontent.com/')
    .replace(/^http:\/\//i, 'https://');
}

/** A cell's rectangle on its sheet, `width` by `height` pixels. */
export function cellRect(p: Extract<TtsPicture, { cell: number }>, width: number, height: number): CropRect {
  return cellRects(width, height, { rows: p.rows, columns: p.columns, count: p.cell + 1, order: 'rows' })[p.cell];
}

/**
 * Whether a 3D model (an .obj's text) is a cardboard standee: a flat upright figure (its two biggest faces, front
 * and back, facing across, most of its surface) on a low base. If so, which part of its picture the figure shows
 * (shares of the picture across and down, as cropped: top-left first) and its base's width (the model's units,
 * which are TTS's at scale 1).
 */
export function standeeOf(obj: string): { x0: number; y0: number; x1: number; y1: number; base: number } | null {
  const vs: number[][] = [];
  const vts: number[][] = [];
  const faces: { v: number[]; t: number[] }[] = [];
  for (const line of obj.split(/\r?\n/)) {
    const p = line.trim().split(/\s+/);
    if (p[0] === 'v') vs.push(p.slice(1, 4).map(Number));
    else if (p[0] === 'vt') vts.push(p.slice(1, 3).map(Number));
    else if (p[0] === 'f') {
      const parts = p.slice(1).map((s) => s.split('/'));
      faces.push({ v: parts.map((q) => Number(q[0]) - 1), t: parts.map((q) => Number(q[1]) - 1) });
    }
  }
  if (!faces.length || faces.length > 20000) return null;
  // Faces grouped by which way they face (to a tenth), with their area, and what they cover of the picture.
  const groups = new Map<string, { area: number; up: number; u0: number; u1: number; v0: number; v1: number; ys: number[]; xs: number[]; zs: number[] }>();
  let total = 0;
  for (const f of faces) {
    const P = f.v.map((i) => vs[i]);
    if (P.length < 3 || P.some((q) => !q || q.some((n) => !Number.isFinite(n)))) return null;
    // Its normal and area (a polygon's, by fanning it into triangles).
    const n = [0, 0, 0];
    for (let i = 1; i + 1 < P.length; i++) {
      const a = P[i].map((x, k) => x - P[0][k]);
      const b = P[i + 1].map((x, k) => x - P[0][k]);
      n[0] += a[1] * b[2] - a[2] * b[1];
      n[1] += a[2] * b[0] - a[0] * b[2];
      n[2] += a[0] * b[1] - a[1] * b[0];
    }
    const len = Math.hypot(...n);
    if (!len) continue;
    const area = len / 2;
    total += area;
    const key = n.map((x) => Math.round((x / len) * 10) / 10).join(',');
    const g = groups.get(key) ?? { area: 0, up: n[1] / len, u0: Infinity, u1: -Infinity, v0: Infinity, v1: -Infinity, ys: [], xs: [], zs: [] };
    g.area += area;
    for (const i of f.t) {
      const t = vts[i];
      if (!t) continue;
      g.u0 = Math.min(g.u0, t[0]);
      g.u1 = Math.max(g.u1, t[0]);
      g.v0 = Math.min(g.v0, t[1]);
      g.v1 = Math.max(g.v1, t[1]);
    }
    for (const q of P) {
      g.xs.push(q[0]);
      g.ys.push(q[1]);
      g.zs.push(q[2]);
    }
    groups.set(key, g);
  }
  const all = [...groups.values()];
  const front = all.filter((g) => Math.abs(g.up) < 0.2).sort((a, b) => b.area - a.area)[0];
  // Its figure (front and back, the same picture) most of it; and a picture part to show.
  if (!front || (front.area * 2) / total < 0.6 || !(front.u1 > front.u0 && front.v1 > front.v0)) return null;
  const span = (xs: number[]) => Math.max(...xs) - Math.min(...xs);
  // Its base: the faces facing up, at its foot; or, with none, half as wide as the figure.
  const tops = all.filter((g) => g.up > 0.9);
  const base = tops.length ? Math.max(...tops.map((g) => Math.max(span(g.xs), span(g.zs)))) : Math.max(span(front.xs), span(front.zs)) / 2;
  const clamp = (v: number) => Math.min(1, Math.max(0, v));
  // (A picture's up is v's 1: down the picture is 1 − v.)
  return { x0: clamp(front.u0), x1: clamp(front.u1), y0: clamp(1 - front.v1), y1: clamp(1 - front.v0), base };
}

// ---- Reading ----

const num = (v: unknown, or = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : or);
const kindOf = (o: TtsObject) => o.Name ?? '';
const isCard = (o: TtsObject) => /^Card(Custom)?$/.test(kindOf(o));
const isDeck = (o: TtsObject) => /^Deck(Custom)?$/.test(kindOf(o));
const isBag = (o: TtsObject) => /Bag$/.test(kindOf(o));
const isInfinite = (o: TtsObject) => /Infinite_Bag$/.test(kindOf(o));
const isDie = (o: TtsObject) => /^Die_(4|6|6_Rounded|8|10|12|20)$/.test(kindOf(o));
const isArt = (o: TtsObject) => !!o.CustomImage?.ImageURL && /^(Custom_Token|Custom_Tile|Custom_Board)$/.test(kindOf(o));
const isModel = (o: TtsObject) => /^Custom_(Model|Assetbundle)$/.test(kindOf(o));
/** TTS's own cardboard figure: a picture standing on a base. */
const isFigurine = (o: TtsObject) => !!o.CustomImage?.ImageURL && kindOf(o) === 'Figurine_Custom';
/** A 3D model's figure, if it might be a cardboard standee (a model and its picture: see standeeOf). */
const figureOf = (o: TtsObject): Extract<TtsPicture, { mesh: string }> | null =>
  kindOf(o) === 'Custom_Model' && o.CustomMesh?.MeshURL && o.CustomMesh.DiffuseURL ? { url: ttsUrl(o.CustomMesh.DiffuseURL), mesh: ttsUrl(o.CustomMesh.MeshURL) } : null;
/** Plain pieces TTS has, and the playing piece each becomes. */
const PLAIN: [RegExp, 'meeple' | 'pawn' | 'cube' | 'disc'][] = [
  [/^Block/, 'cube'],
  [/^(Chip|Checker)/, 'disc'],
  [/^(Chess|PlayerPawn|Go_Game_Piece)/, 'pawn'],
];
const plainShape = (o: TtsObject) => PLAIN.find(([re]) => re.test(kindOf(o)))?.[1];
/** What TTS has that isn't anything on a table to bring (zones, lights, the like): left out without a word. */
const UNSEEN = /Trigger|Zone|FogOfWar|Hand|Tablet|Calculator|Clock|Lighting|Scripting|^Custom_PDF$|3DText|Note/;

/** Facing down: turned over about x or z. */
const faceDown = (t: TtsObject['Transform']) => Math.cos(((t?.rotX ?? 0) * Math.PI) / 180) * Math.cos(((t?.rotZ ?? 0) * Math.PI) / 180) < 0;
/** Its turn on the table, as Shufflevale has it (degrees clockwise, -180 to 180): TTS's 180 is the right way up. */
const angleOf = (t: TtsObject['Transform']) => {
  const r = ((((num(t?.rotY) - 180 + 180) % 360) + 360) % 360) - 180;
  return Math.round(r * 10) / 10;
};

/** The nearest of the app's piece colors to a TTS color (0–1 each). */
function nearestColor(c: TtsObject['ColorDiffuse']): string | undefined {
  if (!c) return undefined;
  const rgb = [num(c.r), num(c.g), num(c.b)].map((v) => v * 255);
  let best: string | undefined;
  let bestD = Infinity;
  for (const hex of Object.values(PIECE_COLORS)) {
    const h = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    const d = h.reduce((n, v, i) => n + (v - rgb[i]) ** 2, 0);
    if (d < bestD) [best, bestD] = [hex, d];
  }
  return best;
}
/** Near enough white (or gray): no color of its own, as most 3D models' tint is. */
const untinted = (c: TtsObject['ColorDiffuse']) => !c || Math.max(num(c.r), num(c.g), num(c.b)) - Math.min(num(c.r), num(c.g), num(c.b)) < 0.08;
/** A color named in words (a bag's "Red Vault Dwellers"). */
const NAMED: [RegExp, string][] = [
  [/\bred\b/i, PIECE_COLORS.Red],
  [/\bblue\b/i, PIECE_COLORS.Blue],
  [/\byellow\b/i, PIECE_COLORS.Yellow],
  [/\bgreen\b/i, PIECE_COLORS.Green],
  [/\borange\b/i, PIECE_COLORS.Orange],
  [/\b(purple|violet)\b/i, PIECE_COLORS.Purple],
  [/\bpink\b/i, PIECE_COLORS.Pink],
  [/\bteal\b/i, PIECE_COLORS.Teal],
  [/\bblack\b/i, PIECE_COLORS.Black],
  [/\bwhite\b/i, PIECE_COLORS.Ivory],
];
const namedColor = (names: string[]) => names.map((n) => NAMED.find(([re]) => re.test(n))?.[1]).find(Boolean);

/** The number a die shows, from which of its rotations (see RotationValues) it's nearest. */
function dieValue(o: TtsObject, sides: number): number {
  const t = o.Transform;
  const values = o.RotationValues ?? [];
  if (!values.length) return 1;
  const off = (a: number, b: number) => Math.abs(((((a - b) % 360) + 540) % 360) - 180);
  let best = values[0];
  let bestD = Infinity;
  for (const v of values) {
    const d = off(num(t?.rotX), num(v.Rotation?.x)) + off(num(t?.rotZ), num(v.Rotation?.z));
    if (d < bestD) [best, bestD] = [v, d];
  }
  const n = Math.round(Number(best.Value));
  return Number.isFinite(n) && n >= 1 && n <= sides ? n : 1;
}

/** A card's faces: its sheet (its own, or its deck's) and which cell, and its back. */
interface CardFace {
  face: Extract<TtsPicture, { cell: number }>;
  back: TtsPicture | null;
  sideways: boolean;
}
function cardFace(id: number, sheets: Record<string, TtsSheet>, sideways: boolean): CardFace | null {
  const sheet = sheets[String(Math.floor(id / 100))];
  const columns = Math.round(num(sheet?.NumWidth, 10));
  const rows = Math.round(num(sheet?.NumHeight, 7));
  const cell = id % 100;
  if (!sheet?.FaceURL || columns < 1 || rows < 1 || cell >= columns * rows) return null;
  const url = ttsUrl(sheet.FaceURL);
  const back: TtsPicture | null = !sheet.BackURL ? null : sheet.UniqueBack ? { url: ttsUrl(sheet.BackURL), columns, rows, cell } : { url: ttsUrl(sheet.BackURL) };
  return { face: { url, columns, rows, cell }, back, sideways };
}

// ---- Working it out ----

/** What's in a TTS table, to say before it's added. */
export interface TtsSummary {
  decks: number;
  cards: number;
  art: number;
  dice: number;
  bags: number;
  /** 3D models, each brought as a playing piece standing in for it. */
  standIns: number;
  /** Cardboard figures, each brought as a token with its picture standing on it. */
  figures: number;
  /** Things left out, by what they are ("PDF"…), and how many. */
  left: Record<string, number>;
}

/** A Shufflevale file's JSON (as deckFile reads it: see unpackBuilt), its pictures by key. */
export interface TtsBuilt {
  file: Record<string, unknown>;
  summary: TtsSummary;
}

/** Every picture a TTS table needs (each once), the board first: what to get before it can be built. */
export function ttsPictures(save: TtsSave): TtsPicture[] {
  const found = new Map<string, TtsPicture>();
  const add = (p: TtsPicture | null) => p && !found.has(pictureKey(p)) && found.set(pictureKey(p), p);
  if (save.TableURL && save.Table === 'Table_Custom') add({ url: ttsUrl(save.TableURL) });
  const walk = (o: TtsObject, sheets: Record<string, TtsSheet>) => {
    const own = { ...sheets, ...(o.CustomDeck ?? {}) };
    if (isCard(o) && o.CardID !== undefined) {
      const f = cardFace(o.CardID, own, !!o.SidewaysCard);
      add(f?.face ?? null);
      add(f?.back ?? null);
    }
    if (isDeck(o)) {
      for (const id of o.DeckIDs ?? []) {
        const f = cardFace(id, own, !!o.SidewaysCard);
        add(f?.face ?? null);
        add(f?.back ?? null);
      }
    }
    if (isArt(o) || isFigurine(o)) add({ url: ttsUrl(o.CustomImage!.ImageURL!) });
    add(figureOf(o));
    // A deck's own cards are read from its DeckIDs; the rest of what's inside things, as it is.
    if (!isDeck(o)) for (const c of o.ContainedObjects ?? []) walk(c, own);
  };
  for (const o of save.ObjectStates ?? []) walk(o, {});
  return [...found.values()];
}

/**
 * A TTS table as a Shufflevale file: its decks, and one table laid out as it was (sized so a usual card of its is a
 * Shufflevale card's size, and all of it fits), with what's in it in words. `pixels` gives each picture's size (by
 * key: see ttsPictures), or nothing for one that couldn't be had: cards without their picture are left out, and art.
 */
export function ttsFile(save: TtsSave, pixels: (key: string) => TtsPixels | undefined): TtsBuilt {
  const name = (save.SaveName ?? '').trim().slice(0, 60) || 'Tabletop Simulator table';
  const left: Record<string, number> = {};
  const leave = (what: string) => (left[what] = (left[what] ?? 0) + 1);

  // Decks: each of TTS's decks one of ours (named for it); cards lying loose, or in bags, go in the deck their sheet's
  // first in, or one of their own for their sheet. Each card's kept once, as many copies as the table holds.
  interface Card {
    id: string;
    name: string;
    face: CardFace;
    copies: number;
  }
  interface Deck {
    id: string;
    name: string;
    cards: Card[];
  }
  const decks: Deck[] = [];
  const cardBy = new Map<string, { deck: Deck; card: Card }>();
  const deckOfSheet = new Map<string, Deck>();
  const newDeck = (deckName: string) => {
    const d: Deck = { id: `d${decks.length + 1}`, name: deckName, cards: [] };
    decks.push(d);
    return d;
  };
  /** A card (by its faces), its deck's and its own id: added to `into` the first time, or else its sheet's deck. */
  const cardOf = (f: CardFace, cardName: string, into?: Deck) => {
    const key = `${pictureKey(f.face)}|${f.back ? pictureKey(f.back) : ''}`;
    const known = cardBy.get(key);
    if (known) {
      known.card.copies++;
      return known;
    }
    if (!pixels(pictureKey(f.face))) return null;
    const deck = into ?? deckOfSheet.get(f.face.url) ?? newDeck(decks.length ? `Cards ${decks.length + 1}` : 'Cards');
    if (!deckOfSheet.has(f.face.url)) deckOfSheet.set(f.face.url, deck);
    const card: Card = { id: `${deck.id}c${deck.cards.length + 1}`, name: cardName || `Card ${deck.cards.length + 1}`, face: f, copies: 1 };
    deck.cards.push(card);
    const found = { deck, card };
    cardBy.set(key, found);
    return found;
  };

  // The usual card's scale (the most cards' on the table), which is made a Shufflevale card's size.
  const scales: number[] = [];
  const noteScales = (o: TtsObject) => {
    if (isCard(o)) scales.push(num(o.Transform?.scaleX, 1));
    if (isDeck(o)) for (let i = 0; i < (o.DeckIDs?.length ?? 0); i++) scales.push(num(o.Transform?.scaleX, 1));
  };
  (save.ObjectStates ?? []).forEach(noteScales);
  const usual = mostOf(scales.map((s) => Math.round(s * 20) / 20)) ?? 1;

  // Where everything is, in TTS's units, for the room it all needs.
  const placed = (save.ObjectStates ?? []).filter((o) => !UNSEEN.test(kindOf(o)) && o.Transform);
  const board = save.TableURL && save.Table === 'Table_Custom' ? { url: ttsUrl(save.TableURL) } : null;
  const xs = placed.map((o) => num(o.Transform?.posX));
  const zs = placed.map((o) => num(o.Transform?.posZ));
  for (const s of save.SnapPoints ?? []) {
    if (!s.Position) continue;
    xs.push(num(s.Position.x));
    zs.push(num(s.Position.z));
  }
  if (board && pixels(pictureKey(board))) {
    xs.push(-TTS_TABLE.w / 2, TTS_TABLE.w / 2);
    zs.push(-TTS_TABLE.h / 2, TTS_TABLE.h / 2);
  }
  const room = TTS_CARD_LONG * usual;
  const [x0, x1] = xs.length ? [Math.min(...xs) - room, Math.max(...xs) + room] : [-10, 10];
  const [z0, z1] = zs.length ? [Math.min(...zs) - room, Math.max(...zs) + room] : [-10, 10];
  // Table units per TTS unit: a usual card at Shufflevale's size, unless that's more than fits.
  const k = Math.min(CARD_LONG / (TTS_CARD_LONG * usual), (FILL * TABLE_W) / (x1 - x0), (FILL * TABLE_H) / (z1 - z0));
  const mid = { x: (x0 + x1) / 2, z: (z0 + z1) / 2 };
  const at = (t: TtsObject['Transform']) => ({
    x: Math.round(TABLE_W / 2 + (num(t?.posX) - mid.x) * k),
    y: Math.round(TABLE_H / 2 - (num(t?.posZ) - mid.z) * k),
  });
  const round = (v: number) => Math.round(v * 1000) / 1000;
  /** A card's scale on the table, from its scale in TTS. */
  const cardScale = (s: number) => round((TTS_CARD_LONG * s * k) / CARD_LONG);
  const pieceScale = (base: number, own: number) => round(Math.min(10, Math.max(0.1, (base * k) / own)));

  let art = 0;
  let dice = 0;
  let bags = 0;
  let standIns = 0;
  let figures = 0;
  const tableCard = (f: { deck: Deck; card: Card }, up: boolean, s: number) => {
    const scale = cardScale(s);
    return { deckId: f.deck.id, cardId: f.card.id, faceUp: up, ...(Math.abs(scale - 1) >= 0.005 ? { scale } : {}) };
  };
  /** A TTS deck's or card's cards, top last (TTS lists a deck's top card first), in their deck. */
  const cardsOf = (o: TtsObject, sheets: Record<string, TtsSheet>, into?: Deck) => {
    const own = { ...sheets, ...(o.CustomDeck ?? {}) };
    const up = !faceDown(o.Transform);
    const s = num(o.Transform?.scaleX, 1);
    const listed = isDeck(o) ? (o.DeckIDs ?? []).map((id, i) => ({ id, nick: o.ContainedObjects?.[i]?.Nickname ?? '' })) : [{ id: num(o.CardID, -1), nick: o.Nickname ?? '' }];
    const deck = isDeck(o) && !into ? undefined : into;
    // A deck of ours for a TTS deck (named for it), made when its first card is.
    let mine = deck;
    const out = listed.flatMap(({ id, nick }) => {
      const f = cardFace(id, own, !!o.SidewaysCard);
      if (!f) return [];
      if (isDeck(o) && !mine && !cardBy.has(`${pictureKey(f.face)}|${f.back ? pictureKey(f.back) : ''}`) && pixels(pictureKey(f.face))) {
        mine = newDeck((o.Nickname ?? '').trim() || `Deck ${decks.length + 1}`);
      }
      const found = cardOf(f, nick.trim(), mine);
      return found ? [tableCard(found, up, s)] : [];
    });
    return out.reverse();
  };

  /** A thing in TTS as pieces and cards of ours (in a bag, `inBag`: no place of its own), or nothing. */
  type Item = { card: ReturnType<typeof tableCard> } | { piece: Record<string, unknown> };
  const itemsOf = (o: TtsObject, sheets: Record<string, TtsSheet>, names: string[], depth: number): Item[] => {
    const own = { ...sheets, ...(o.CustomDeck ?? {}) };
    if (isCard(o) || isDeck(o)) return cardsOf(o, own).map((card) => ({ card }));
    const piece = pieceOf(o, own, names, depth);
    return piece ? [{ piece }] : [];
  };
  const pieceOf = (o: TtsObject, sheets: Record<string, TtsSheet>, names: string[], depth: number): Record<string, unknown> | null => {
    const t = o.Transform;
    const s = num(t?.scaleX, 1);
    const where = { ...at(t), id: '' };
    const label = (o.Nickname ?? '').trim();
    if (isArt(o)) {
      const front = { url: ttsUrl(o.CustomImage!.ImageURL!) };
      const px = pixels(pictureKey(front));
      if (!px) {
        leave('picture that couldn’t be downloaded');
        return null;
      }
      art++;
      const long = TTS_TOKEN * s * k;
      const [w, h] = px.w >= px.h ? [long, (long * px.h) / px.w] : [(long * px.w) / px.h, long];
      return { ...where, kind: 'art', value: 0, image: pictureKey(front), w: Math.round(w), h: Math.round(h), angle: angleOf(t), ...(o.Locked ? { locked: true } : {}) };
    }
    if (isDie(o)) {
      dice++;
      const sides = Number(kindOf(o).match(/\d+/)?.[0] ?? 6);
      const color = nearestColor(o.ColorDiffuse);
      return { ...where, kind: 'die', sides, value: dieValue(o, sides), ...(color ? { color } : {}), scale: pieceScale(TTS_DIE * s, PIECE_SIZE.die.w) };
    }
    if (isBag(o)) {
      bags++;
      const inside = depth < 2 ? (o.ContainedObjects ?? []).flatMap((c) => itemsOf(c, sheets, [label, ...names], depth + 1)).reverse() : [];
      const color = nearestColor(o.ColorDiffuse);
      const [first] = inside;
      return {
        ...where,
        kind: 'bag',
        value: 0,
        ...(label ? { label } : {}),
        ...(color ? { color } : {}),
        scale: pieceScale(TTS_BAG * s, PIECE_SIZE.bag.w),
        ...(isInfinite(o) ? (first ? { supply: first } : {}) : inside.length ? { items: inside } : {}),
      };
    }
    // A cardboard figure (TTS's own, or a model that's one): a token with its picture standing up on it.
    const figure = figureOf(o);
    const standee = figure && pixels(pictureKey(figure))?.base ? figure : isFigurine(o) ? { url: ttsUrl(o.CustomImage!.ImageURL!) } : null;
    if (standee && pixels(pictureKey(standee))) {
      figures++;
      const base = pixels(pictureKey(standee))?.base ?? TTS_FIGURINE_BASE;
      const color = (!untinted(o.ColorDiffuse) && nearestColor(o.ColorDiffuse)) || namedColor([label, ...names]) || PIECE_COLORS.Black;
      return { ...where, kind: 'token', value: 1, image: pictureKey(standee), standing: true, tokenShape: 'circle', thickness: 0.5, color, scale: pieceScale(base * s, PIECE_SIZE.token.w) };
    }
    const shape = isModel(o) ? 'pawn' : plainShape(o);
    if (shape) {
      if (isModel(o)) standIns++;
      const color = (!untinted(o.ColorDiffuse) && nearestColor(o.ColorDiffuse)) || namedColor([label, ...names]) || nearestColor(o.ColorDiffuse);
      return { ...where, kind: 'meeple', shape, value: 0, ...(label ? { label } : {}), ...(color ? { color } : {}) };
    }
    if (kindOf(o) === 'Counter') return { ...where, kind: 'counter', value: Math.round(num(o.Value)), ...(label ? { label } : {}) };
    if (kindOf(o) === '3DText' && o.Text?.Text) return { ...where, kind: 'text', value: 0, label: o.Text.Text.slice(0, 200) };
    if (/PDF/.test(kindOf(o))) leave('PDF');
    else if (!UNSEEN.test(kindOf(o))) leave(kindOf(o) || 'thing');
    return null;
  };

  // The table: the board underneath, then each stack and piece where it lies, lowest first.
  const stacks: Record<string, unknown>[] = [];
  const pieces: Record<string, unknown>[] = [];
  if (board) {
    const px = pixels(pictureKey(board));
    if (px) {
      art++;
      pieces.push({ id: '', kind: 'art', value: 0, image: pictureKey(board), ...at({ posX: 0, posZ: 0 }), w: Math.round(TTS_TABLE.w * k), h: Math.round(TTS_TABLE.h * k), locked: true, shadow: false });
    } else leave('picture that couldn’t be downloaded');
  }
  const order = [...(save.ObjectStates ?? [])].sort((a, b) => num(a.Transform?.posY) - num(b.Transform?.posY));
  for (const o of order) {
    if (isCard(o) || isDeck(o)) {
      const cards = cardsOf(o, {});
      if (cards.length) stacks.push({ id: `s${stacks.length + 1}`, ...at(o.Transform), angle: angleOf(o.Transform), cards, ...(o.Locked ? { locked: true } : {}) });
      continue;
    }
    const piece = pieceOf(o, {}, [], 0);
    if (piece) pieces.push(piece);
  }
  // Boards and tokens (custom art) first, under the rest.
  pieces.sort((a, b) => (a.kind === 'art' ? 0 : 1) - (b.kind === 'art' ? 0 : 1));

  const shapeOf = (d: Deck) => {
    const f = d.cards[0]?.face;
    const px = f && pixels(pictureKey(f.face));
    if (!px) return undefined;
    const ratio = px.w / f.face.columns / (px.h / f.face.rows);
    const standard = 63.5 / 88.9;
    if (Math.abs(ratio / standard - 1) < 0.06) return { kind: 'standard' };
    if (Math.abs(ratio * standard - 1) < 0.06) return { kind: 'standard', landscape: true };
    const [w, h] = ratio < 1 ? [88.9 * ratio, 88.9] : [88.9, 88.9 / ratio];
    return { kind: 'custom', width: Math.round(w * 10) / 10, height: Math.round(h * 10) / 10, unit: 'mm' };
  };
  // Snap points: card spots. One a card lies on takes its size (the card moved into its middle); the rest, the size
  // most of those took. One that would mostly cover another (snap points close together, for tokens) is left out.
  const mmOf = (deckId: string) => {
    const d = decks.find((x) => x.id === deckId);
    const s = d && shapeOf(d);
    if (s?.kind === 'custom') return { w: s.width as number, h: s.height as number };
    return s?.landscape ? { w: 88.9, h: 63.5 } : { w: 63.5, h: 88.9 };
  };
  type Placed = { x: number; y: number; angle: number; cards: { deckId: string; scale?: number }[] };
  const footprint = (s: Placed) => {
    const top = s.cards[s.cards.length - 1];
    const mm = mmOf(top.deckId);
    const scale = top.scale ?? 1;
    const sideways = Math.abs(Math.abs(s.angle) - 90) < 45;
    const [w, h] = [mm.w * UNITS_PER_MM * scale, mm.h * UNITS_PER_MM * scale];
    return sideways ? { w: h, h: w } : { w, h };
  };
  const snapAt = (save.SnapPoints ?? []).flatMap((p) => (p.Position ? [at({ posX: num(p.Position.x), posZ: num(p.Position.z) })] : []));
  const used = new Set<Placed>();
  const matched = snapAt.map((p) => {
    let best: Placed | undefined;
    let near = Infinity;
    for (const s of stacks as Placed[]) {
      if (used.has(s)) continue;
      const f = footprint(s);
      const d = Math.hypot(s.x - p.x, s.y - p.y);
      if (d < Math.min(f.w, f.h) / 2 && d < near) [best, near] = [s, d];
    }
    if (!best) return null;
    used.add(best);
    const f = footprint(best);
    best.x = p.x;
    best.y = p.y;
    // Turned as its card is (to the nearest quarter), so cards put in it lie that way too.
    const angle = normalizeQuarter(best.angle);
    return { w: Math.round(f.w + 2 * SPOT_ROOM), h: Math.round(f.h + 2 * SPOT_ROOM), angle };
  });
  const sizes = matched.filter((m): m is { w: number; h: number; angle: number } => !!m);
  const usualSpot = sizes.length
    ? sizes[sizes.map((m) => `${m.w}x${m.h}`).indexOf(mostOf(sizes.map((m) => `${m.w}x${m.h}`))!)]
    : { w: Math.round(63.5 * UNITS_PER_MM * cardScale(usual) + 2 * SPOT_ROOM), h: Math.round(88.9 * UNITS_PER_MM * cardScale(usual) + 2 * SPOT_ROOM), angle: 0 };
  // (Sizes here are across and down the table; a spot turned a quarter keeps its own the other way round.)
  const spots: { x: number; y: number; w: number; h: number; angle: number }[] = [];
  const overlap = (a: (typeof spots)[number], b: (typeof spots)[number]) =>
    Math.max(0, Math.min(a.x + a.w / 2, b.x + b.w / 2) - Math.max(a.x - a.w / 2, b.x - b.w / 2)) *
    Math.max(0, Math.min(a.y + a.h / 2, b.y + b.h / 2) - Math.max(a.y - a.h / 2, b.y - b.h / 2));
  // An empty one in line with one holding a card (the nearest in its column, or in its row): that one's size; of
  // the two, the one that leaves it clear of the snap points round it (a column's, if both do).
  const LINED_UP = 15;
  const filled = snapAt.flatMap((p, i) => (matched[i] ? [{ ...p, ...matched[i]! }] : []));
  const linedUp = (p: { x: number; y: number }) => {
    const nearest = (list: typeof filled, d: (o: (typeof filled)[number]) => number) => [...list].sort((a, b) => d(a) - d(b))[0];
    const column = nearest(filled.filter((o) => Math.abs(o.x - p.x) < LINED_UP), (o) => Math.abs(o.y - p.y));
    const row = nearest(filled.filter((o) => Math.abs(o.y - p.y) < LINED_UP), (o) => Math.abs(o.x - p.x));
    const crowding = (s: { w: number; h: number }) => snapAt.filter((o) => o !== p && Math.abs(o.x - p.x) < s.w && Math.abs(o.y - p.y) < s.h).length;
    if (column && row) return crowding(row) < crowding(column) ? row : column;
    return column ?? row;
  };
  const sizeAt = (p: { x: number; y: number }, i: number) => {
    const own = matched[i] ?? linedUp(p) ?? usualSpot;
    return { w: own.w, h: own.h, angle: own.angle };
  };
  // Those with cards first, so they're the ones kept.
  const tried = snapAt.map((p, i) => ({ ...p, ...sizeAt(p, i), held: !!matched[i] })).sort((a, b) => Number(b.held) - Number(a.held));
  for (const s of tried) if (s.held || !spots.some((o) => overlap(s, o) > 0.25 * Math.min(s.w * s.h, o.w * o.h))) spots.push(s);
  // Under everything but the board.
  pieces.splice(
    board && pieces[0]?.locked ? 1 : 0,
    0,
    ...spots.slice(0, MAX_SPOTS).map((s) => {
      const quarter = Math.abs(s.angle) === 90;
      return { id: '', kind: 'spot', value: 0, x: s.x, y: s.y, w: quarter ? s.h : s.w, h: quarter ? s.w : s.h, ...(s.angle ? { angle: s.angle } : {}) };
    }),
  );

  const fileDecks = decks
    .filter((d) => d.cards.length)
    .map((d) => {
      // Its back: the one most of its cards have; any card with another has its own.
      const backs = d.cards.map((c) => (c.face.back ? pictureKey(c.face.back) : ''));
      const back = mostOf(backs.filter(Boolean)) ?? null;
      const shape = shapeOf(d);
      return {
        id: d.id,
        name: d.name.slice(0, 60),
        ...(shape ? { cardShape: shape } : {}),
        back: back && pixels(back) ? back : null,
        cards: d.cards.map((c, i) => {
          const own = backs[i] && backs[i] !== back && pixels(backs[i]) ? backs[i] : undefined;
          return { id: c.id, name: c.name.slice(0, 60), ...(c.copies > 1 ? { copies: Math.min(99, c.copies) } : {}), image: pictureKey(c.face.face), ...(own ? { back: own } : {}) };
        }),
      };
    });
  const area = { x: Math.round(TABLE_W / 2 - ((x1 - x0) * k) / 2), y: Math.round(TABLE_H / 2 - ((z1 - z0) * k) / 2), w: Math.round((x1 - x0) * k), h: Math.round((z1 - z0) * k) };
  const table = {
    name,
    stacks,
    hands: [[], [], [], []],
    handNames: ['Hand 1', 'Hand 2', 'Hand 3', 'Hand 4'],
    background: 'charcoal',
    ...(pieces.length ? { pieces } : {}),
    focus: area,
  };
  const cards = fileDecks.reduce((n, d) => n + d.cards.length, 0);
  return {
    file: { kind: 'shufflevale-decks', version: 2, decks: fileDecks, images: {}, tables: [table] },
    summary: { decks: fileDecks.length, cards, art, dice, bags, standIns, figures, left },
  };
}

/** An angle to the nearest quarter turn (−90, 0, 90 or 180). */
function normalizeQuarter(a: number): number {
  const q = (((Math.round(a / 90) % 4) + 4) % 4) * 90;
  return q === 270 ? -90 : q;
}

/** The commonest of some values (the first, of those as common). */
function mostOf<T>(values: T[]): T | undefined {
  const counts = new Map<T, number>();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  let best: T | undefined;
  let most = 0;
  for (const [v, n] of counts) if (n > most) [best, most] = [v, n];
  return best;
}

/** What's in a TTS table, in words, beyond its decks and table: "28 3D figures are shown as playing pieces." */
export function ttsNotes(s: TtsSummary): string[] {
  const notes: string[] = [];
  if (s.standIns) notes.push(s.standIns === 1 ? '1 3D figure is shown as a playing piece.' : `${s.standIns} 3D figures are shown as playing pieces.`);
  const left = Object.entries(s.left).map(([what, n]) => `${n} ${what}${n === 1 || what.endsWith('d') ? '' : 's'}`);
  if (left.length) notes.push(`Left out: ${left.join(', ')}.`);
  return notes;
}
