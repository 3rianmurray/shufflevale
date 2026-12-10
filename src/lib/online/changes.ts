// What someone else's move changed on an online table, to show it: what slides to where it's gone, and what's marked.
// Pure logic here, so it can be tested.

import { bagItems, itemLook } from '../sandbox.ts';
import type { PieceKind, SandboxCard, SandboxStack, SandboxTable, TablePiece } from '../sandbox.ts';
import { canonical } from './sync.ts';

export interface Spot {
  x: number;
  y: number;
  angle: number;
}

/** Something that moved: `s:<id>` a stack or `p:<id>` a piece, and where it was. */
export interface Slide {
  key: string;
  from: Spot;
  /** A stack's cards that came from there (by iid; those on top). */
  cards: string[];
  /** The top one was turned over as it went. */
  flip?: boolean;
}

/** A die rolled (or a coin flipped, or a spinner spun): where it landed, and how far that is from where it was. */
export interface Roll {
  id: string;
  kind: PieceKind;
  dx: number;
  dy: number;
  to: { x: number; y: number };
}

/** An end of a flight: a spot on the table, a player's hand, or (null) nowhere on it: it's only just been added. */
export type End = Spot | { hand: number } | null;

/** A card (or a piece) that flies on its own: into a stack among others, into or out of a hand, or into a bag. */
export interface Flight {
  id: string;
  /** As it sets off. */
  card?: SandboxCard;
  piece?: TablePiece;
  from: End;
  to: End;
  /** Which way up a card lands. */
  face: boolean;
  /** The cards not seen where they've gone till it lands. */
  hides: string[];
}

/** Something that changed. */
export interface Change {
  key: string;
  /** Where it was, if it moved. */
  from?: Spot;
  /** It's no longer on the table: it was at `from`. */
  gone?: boolean;
}

export interface Changes {
  slides: Slide[];
  flights: Flight[];
  /** (These don't slide: they tumble there.) */
  rolls: Roll[];
  /** Whether any card was turned over. */
  flipped: boolean;
  /** The stacks shuffled. */
  shuffles: string[];
  changed: Change[];
}

/** More than this at once (a whole table set up, say) isn't slid, or marked, one by one. */
const MOST = 40;
/** The most cards flown one by one at once; and the most stacks added at once that fly in. */
const MOST_FLIGHTS = 150;
const MOST_ADDED = 12;

const spot = (o: { x: number; y: number; angle?: number }): Spot => ({ x: o.x, y: o.y, angle: o.angle ?? 0 });
const apart = (a: Spot, b: Spot) => Math.hypot(a.x - b.x, a.y - b.y) > 0.5 || Math.abs(a.angle - b.angle) > 0.5;

/** What's seen of a stack or piece. (Not whether it's locked or grouped, nor what it's drawn over.) */
const stackLook = (s: SandboxStack) => canonical([s.cards.map((c) => [c.iid, c.faceUp, c.scale ?? 1])]);
const pieceLook = (p: TablePiece) => canonical({ ...p, x: 0, y: 0, angle: 0, locked: undefined, group: undefined, over: undefined, scroll: undefined });

/** What changed, from a table as it was to as it is. */
export function whatChanged(before: SandboxTable, after: SandboxTable): Changes {
  const slides: Slide[] = [];
  const flights: Flight[] = [];
  const added: Flight[] = [];
  const rolls: Roll[] = [];
  const shuffles: string[] = [];
  let flipped = false;
  const changed: Change[] = [];

  const stacksWere = new Map(before.stacks.map((s) => [s.id, s]));
  /** Which stack each card was in. */
  const wasIn = new Map(before.stacks.flatMap((s) => s.cards.map((c) => [c.iid, s] as const)));
  const wasUp = new Map(before.stacks.flatMap((s) => s.cards.map((c) => [c.iid, c.faceUp] as const)));
  const turned = (c: { iid: string; faceUp: boolean }) => wasUp.has(c.iid) && wasUp.get(c.iid) !== c.faceUp;
  /** Where every card was: in a stack, a hand or a bag; and every piece in a bag. */
  const cardsWere = new Map<string, { card: SandboxCard; end: Spot | { hand: number }; stack?: SandboxStack }>();
  const baggedWere = new Map<string, Spot>();
  const supplies = new Map<string, Spot>();
  for (const s of before.stacks) for (const card of s.cards) cardsWere.set(card.iid, { card, end: spot(s), stack: s });
  before.hands.forEach((h, hand) => h.forEach((card) => cardsWere.set(card.iid, { card, end: { hand } })));
  for (const p of before.pieces ?? []) {
    if (p.supply) supplies.set(itemLook(p.supply), spot(p));
    if (p.kind !== 'bag') continue;
    for (const i of bagItems(p)) {
      if (i.card) cardsWere.set(i.card.iid, { card: i.card, end: spot(p) });
      else if (i.piece) baggedWere.set(i.piece.id, spot(p));
    }
  }
  /** (What's fresh out of a supply is from its bag.) */
  const cameFrom = (card: SandboxCard): End => cardsWere.get(card.iid)?.end ?? supplies.get(itemLook({ card })) ?? null;
  const onTable = new Set(after.stacks.flatMap((s) => s.cards.map((c) => c.iid)));

  for (const s of after.stacks) {
    const was = stacksWere.get(s.id);
    if (was === s) continue;
    const key = `s:${s.id}`;
    const now = spot(s);
    const moved = !was || apart(spot(was), now);
    if (was && (s.shuffled ?? 0) > (was.shuffled ?? 0)) {
      shuffles.push(s.id);
      changed.push(moved ? { key, from: spot(was) } : { key });
      continue;
    }
    if (!moved && stackLook(was) === stackLook(s)) continue;
    if (s.cards.some(turned)) flipped = true;
    const top = s.cards[s.cards.length - 1];
    const origin = wasIn.get(top.iid);
    // Cards come from elsewhere, to join others here (or from several places): each flies in. (But one onto a stack, or
    // all from one place, slide.)
    const home = (c: SandboxCard) => {
      const o = wasIn.get(c.iid);
      return !!o && (o === was || !apart(spot(o), now));
    };
    const came = s.cards.filter((c) => !home(c));
    const together = came.length > 0 && came.every((c) => wasIn.get(c.iid) && wasIn.get(c.iid) === wasIn.get(came[0].iid));
    const slid = together && came.length === (came.length === s.cards.length ? s.cards.length : 1) && came.includes(top);
    if (came.length && !slid) {
      if (came.length === s.cards.length && came.every((c) => !cameFrom(c))) {
        added.push({ id: top.iid, card: top, from: null, to: now, face: top.faceUp, hides: s.cards.map((c) => c.iid) });
      } else {
        for (const c of came) {
          const before_ = cardsWere.get(c.iid);
          // (Out of a hand, it's as it lands: how it was held isn't for seeing.)
          const card = before_ && !('hand' in before_.end) ? { ...c, faceUp: before_.card.faceUp } : c;
          flights.push({ id: c.iid, card, from: cameFrom(c), to: now, face: c.faceUp, hides: [c.iid] });
        }
        if (was && moved) slides.push({ key, from: spot(was), cards: s.cards.filter(home).map((c) => c.iid) });
      }
      changed.push(origin && apart(spot(origin), now) ? { key, from: spot(origin) } : { key });
      continue;
    }
    if (origin && apart(spot(origin), now)) {
      // The top cards that came from the same place, together.
      let n = 0;
      while (n < s.cards.length && wasIn.get(s.cards[s.cards.length - 1 - n].iid) === origin) n += 1;
      const from = spot(origin);
      slides.push({ key, from, cards: s.cards.slice(-n).map((c) => c.iid), ...(turned(top) ? { flip: true } : {}) });
      changed.push({ key, from });
      continue;
    }
    // Only lost cards, all to elsewhere on the table: what's marked is where they went.
    if (was && !moved) {
      const still = new Set(s.cards.map((c) => c.iid));
      const left = { ...was, cards: was.cards.filter((c) => still.has(c.iid)) };
      const lost = was.cards.filter((c) => !still.has(c.iid));
      if (lost.length && lost.every((c) => onTable.has(c.iid)) && stackLook(left) === stackLook(s)) continue;
    }
    changed.push({ key });
  }
  const stacksAre = new Set(after.stacks.map((s) => s.id));
  for (const s of before.stacks) {
    // (Merged into another, it's that one that's marked.)
    if (!stacksAre.has(s.id) && s.cards.some((c) => !onTable.has(c.iid))) changed.push({ key: `s:${s.id}`, from: spot(s), gone: true });
  }

  // Into hands, and bags.
  after.hands.forEach((h, hand) => {
    if (h === before.hands[hand]) return;
    for (const c of h) {
      const was = cardsWere.get(c.iid);
      if (!was || ('hand' in was.end && was.end.hand === hand)) continue;
      const faceUp = !('hand' in was.end) && was.card.faceUp;
      flights.push({ id: c.iid, card: { ...c, faceUp }, from: was.end, to: { hand }, face: faceUp, hides: [] });
    }
  });
  for (const bag of after.pieces ?? []) {
    if (bag.kind !== 'bag' || before.pieces?.includes(bag)) continue;
    for (const i of bagItems(bag)) {
      const was = i.card && cardsWere.get(i.card.iid);
      const out = i.piece && before.pieces?.find((p) => p.id === i.piece!.id);
      if (was && (was.stack || 'hand' in was.end)) {
        const faceUp = !('hand' in was.end) && was.card.faceUp;
        flights.push({ id: was.card.iid, card: { ...was.card, faceUp }, from: was.end, to: spot(bag), face: faceUp, hides: [] });
      } else if (out) flights.push({ id: out.id, piece: out, from: spot(out), to: spot(bag), face: true, hides: [] });
    }
  }

  const piecesWere = new Map((before.pieces ?? []).map((p) => [p.id, p]));
  for (const p of after.pieces ?? []) {
    const was = piecesWere.get(p.id);
    if (was === p) continue;
    const key = `p:${p.id}`;
    if (was && (p.rolled ?? 0) > (was.rolled ?? 0)) {
      rolls.push({ id: p.id, kind: p.kind, dx: p.x - was.x, dy: p.y - was.y, to: { x: p.x, y: p.y } });
      changed.push(apart(spot(was), spot(p)) ? { key, from: spot(was) } : { key });
    } else if (was && apart(spot(was), spot(p))) {
      slides.push({ key, from: spot(was), cards: [] });
      changed.push({ key, from: spot(was) });
    } else if (!was && (baggedWere.has(p.id) || supplies.has(itemLook({ piece: p })))) {
      // Out of a bag.
      const from = baggedWere.get(p.id) ?? supplies.get(itemLook({ piece: p }))!;
      slides.push({ key, from, cards: [] });
      changed.push({ key, from });
    } else if (!was || pieceLook(was) !== pieceLook(p)) changed.push({ key });
  }
  const piecesAre = new Set((after.pieces ?? []).map((p) => p.id));
  for (const p of before.pieces ?? []) if (!piecesAre.has(p.id)) changed.push({ key: `p:${p.id}`, from: spot(p), gone: true });

  const flying = [...flights, ...(added.length > MOST_ADDED ? [] : added)].slice(0, MOST_FLIGHTS);
  return { slides: slides.length > MOST ? [] : slides, flights: flying, rolls, flipped, shuffles, changed: changed.slice(0, MOST) };
}

/** Something changed, marked till it's been seen: by whom (their seat), and an id of its own (new if changed again). */
export interface Mark extends Change {
  id: string;
  seat: number;
  /** It was laid out in a grid with others: those with the same `box` are marked together, by one box round them all. */
  box?: string;
}

/** The marks, with new changes added (those laid out in a grid together, if `gridded`). Something changed again is marked afresh, from where it first was. */
export function addMarks(marks: Mark[], changed: Change[], seat: number, stamp: number, gridded?: string[]): Mark[] {
  const was = new Map(marks.map((m) => [m.key, m]));
  const fresh = changed.map((c) => ({ ...c, from: was.get(c.key)?.from ?? c.from, seat, id: `${stamp}:${c.key}`, ...(gridded?.includes(c.key) ? { box: `${seat}:${stamp}` } : {}) }));
  const keys = new Set(fresh.map((m) => m.key));
  return [...marks.filter((m) => !keys.has(m.key)), ...fresh].slice(-MOST);
}

/** Something sliding, `t` (0 to 1) of the way from one spot to another, turning the short way round. */
export function between(from: Spot, to: Spot, t: number): Spot {
  const turn = ((((to.angle - from.angle + 180) % 360) + 360) % 360) - 180;
  return { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t, angle: to.angle - turn * (1 - t) };
}

/** The part of the screen the table's seen in. */
export interface Space {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** Which edge of the screen a point is off, or null if it's in view. */
export function offEdge(at: { x: number; y: number }, space: Space): keyof Space | null {
  const past: Record<keyof Space, number> = { left: space.left - at.x, right: at.x - space.right, top: space.top - at.y, bottom: at.y - space.bottom };
  const edge = (Object.keys(past) as (keyof Space)[]).reduce((a, b) => (past[b] > past[a] ? b : a));
  return past[edge] > 0 ? edge : null;
}
