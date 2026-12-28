// Flip 7 computer players (Online only, for now). A table with a Flip 7 deck on it gets seats: zones holding each
// player's cards, a computer's or a person's. A computer, tapped, plays its turn: it draws or stays, weighing the
// odds from what's left in the draw pile, its score this round and everyone's on the score pad (first to 200 wins);
// and when it turns up a Freeze, a Flip Three or a spare Second Chance, it chooses who gets it. Each step is a frame
// (the table as it is then, and what happened) for the table to show one after the other.
// Pure logic here (no React, no phone), so it can be tested.

import {
  addPiece,
  cardSizeOf,
  newPiece,
  pieceSizeOf,
  scoreColumns,
  scoreNames,
  setPiece,
  shuffled,
  zoneAt,
  SCORE_MAX_PLAYERS,
  TABLE_H,
  TABLE_W,
  ZONE_GAP,
} from './sandbox.ts';
import type { CardSize, Flip7Seat, SandboxCard, SandboxStack, SandboxTable, TablePiece } from './sandbox.ts';

/** Points to win. */
export const FLIP7_WIN = 200;
/** The bonus for seven different numbers. */
export const FLIP7_BONUS = 15;
/** The most computers at a table. */
export const FLIP7_CPUS = 3;
/** How many cards a seat holds across, and down. */
const SEAT_COLS = 7;
const SEAT_ROWS = 2;

/** Whether a deck is a Flip 7 deck: "Flip 7" (or "Flip Seven") anywhere in its name. */
export const isFlip7Deck = (name: string) => /flip\s*-?\s*(7|seven)/i.test(name);

/** What a Flip 7 card is: a number (0 to 12), a +2 to +10, the x2, or an action (Freeze, Flip Three, Second Chance). */
export type F7Card = { t: 'num'; n: number } | { t: 'plus'; n: number } | { t: 'x2' } | { t: 'freeze' } | { t: 'flip3' } | { t: 'second' };

const WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];

/** A card read from its name (none if it can't be told). */
export function f7Card(name: string | undefined): F7Card | null {
  if (!name) return null;
  const s = name.toLowerCase();
  if (/freeze/.test(s)) return { t: 'freeze' };
  if (/flip\s*-?\s*(3|three)/.test(s)) return { t: 'flip3' };
  if (/chance/.test(s)) return { t: 'second' };
  if (/(^|[^a-z0-9])(x|×)\s*2\b|\b2\s*(x|×)($|[^a-z0-9])|times\s*(2|two)|double/.test(s)) return { t: 'x2' };
  const plus = s.match(/(\+|plus)\s*(\d+)/);
  if (plus) return { t: 'plus', n: Number(plus[2]) };
  const digits = s.match(/\d+/g);
  if (digits && digits.length === 1 && Number(digits[0]) <= 12) return { t: 'num', n: Number(digits[0]) };
  for (let n = WORDS.length - 1; n >= 0; n--) if (new RegExp(`\\b${WORDS[n]}\\b`).test(s)) return { t: 'num', n };
  return null;
}

/** What a player holds this round. */
export interface F7Hand {
  nums: number[];
  plus: number[];
  x2: boolean;
  /** How many Second Chances. */
  second: number;
  freeze: boolean;
  /** The Flip Three cards held, by card. */
  flip3: string[];
}

export function handOf(cards: { iid: string; card: F7Card | null }[]): F7Hand {
  const h: F7Hand = { nums: [], plus: [], x2: false, second: 0, freeze: false, flip3: [] };
  for (const { iid, card } of cards) {
    if (!card) continue;
    if (card.t === 'num') h.nums.push(card.n);
    else if (card.t === 'plus') h.plus.push(card.n);
    else if (card.t === 'x2') h.x2 = true;
    else if (card.t === 'second') h.second++;
    else if (card.t === 'freeze') h.freeze = true;
    else h.flip3.push(iid);
  }
  return h;
}

/** Whether a hand's gone bust: a number twice. */
export const isBust = (h: Pick<F7Hand, 'nums'>) => new Set(h.nums).size < h.nums.length;
/** Whether a hand has seven different numbers. */
export const hasSeven = (h: Pick<F7Hand, 'nums'>) => new Set(h.nums).size >= 7;

/** A hand's points this round: its numbers (doubled by the x2), then the +s, then 15 for seven numbers; bust, none. */
export function roundScore(h: Pick<F7Hand, 'nums' | 'plus' | 'x2'>): number {
  if (isBust(h)) return 0;
  const sum = h.nums.reduce((a, b) => a + b, 0);
  return (h.x2 ? sum * 2 : sum) + h.plus.reduce((a, b) => a + b, 0) + (hasSeven(h) ? FLIP7_BONUS : 0);
}

/** A hand with one more card. */
function plus1(h: F7Hand, c: F7Card): F7Hand {
  if (c.t === 'num') return { ...h, nums: [...h.nums, c.n] };
  if (c.t === 'plus') return { ...h, plus: [...h.plus, c.n] };
  if (c.t === 'x2') return { ...h, x2: true };
  return h;
}

// ---- What a computer weighs ----

/** A seat as a player sees it: its hand, this round's points, its total on the score pad, and whether it's still in. */
export interface F7Player {
  id: string;
  name: string;
  cpu: boolean;
  hand: F7Hand;
  score: number;
  total: number;
  active: boolean;
}

/** The chance the next card is a number already held (with a Second Chance, it only costs the Second Chance). */
export function bustChance(h: F7Hand, left: F7Card[]): number {
  if (!left.length) return 0;
  const held = new Set(h.nums);
  return left.filter((c) => c.t === 'num' && held.has(c.n)).length / left.length;
}

/** Where a player stands in the game: their total, with this round's points if they keep them. */
const standing = (p: F7Player) => p.total + p.score;

/**
 * Whether a computer draws another card: it does if what it can expect from the next card (each card left in the
 * draw pile, by its points; a number it holds, nothing, or the points it has with a Second Chance) beats keeping
 * what it has. Behind someone near 200 it takes more risk; near 200 itself, less; and it stays once this round's
 * points win the game.
 */
export function wantsHit(me: F7Player, others: F7Player[], left: F7Card[]): boolean {
  if (!me.active) return false;
  if (!me.hand.nums.length || !left.length) return !!left.length;
  const mine = standing(me);
  const best = Math.max(0, ...others.map(standing));
  if (mine >= FLIP7_WIN && mine > best) return false;
  const held = new Set(me.hand.nums);
  let expect = 0;
  for (const c of left) {
    if (c.t === 'num' && held.has(c.n)) expect += me.hand.second ? me.score : 0;
    else expect += roundScore(plus1(me.hand, c));
  }
  expect /= left.length;
  const need = best >= FLIP7_WIN - 30 && best > mine ? 0.9 : mine >= FLIP7_WIN - 50 ? 1.08 : 1;
  return expect > me.score * need;
}

/** The chance a hand goes bust over the next three cards (roughly: as if each were drawn from the same pile). */
const bustIn3 = (h: F7Hand, left: F7Card[]) => 1 - (1 - bustChance(h, left) * (h.second ? 0.3 : 1)) ** 3;
/** How much a player near the finish counts for more. */
const threat = (p: F7Player) => (standing(p) >= FLIP7_WIN - 30 ? 1.5 : 1);

/**
 * Who a computer gives a Freeze to (one still in, itself too): the player it costs most (one with few points this
 * round, more so one near 200); or itself, to keep its points, when it would stay anyway and no one's worth
 * freezing; itself when no one else is still in.
 */
export function pickFreeze(me: F7Player, others: F7Player[], left: F7Card[]): string {
  const rivals = others.filter((p) => p.active);
  if (!rivals.length) return me.id;
  const cost = (p: F7Player) => Math.max(0, 25 - p.score) * threat(p);
  const best = rivals.reduce((a, b) => (cost(b) > cost(a) ? b : a));
  if (me.active && me.score >= 15 && cost(best) < 12 && !wantsHit(me, others, left)) return me.id;
  return best.id;
}

/**
 * Who a computer gives a Flip Three to (one still in, itself too): the player likeliest to lose most by it (bust
 * over three cards, with many points this round, more so one near 200); or itself, when it's unlikely to bust and
 * no one else is worth it; itself when no one else is still in.
 */
export function pickFlip3(me: F7Player, others: F7Player[], left: F7Card[]): string {
  const rivals = others.filter((p) => p.active);
  if (!rivals.length) return me.id;
  const harm = (p: F7Player) => {
    const bust = bustIn3(p.hand, left);
    return (bust * p.score - (1 - bust) * 6) * threat(p);
  };
  const best = rivals.reduce((a, b) => (harm(b) > harm(a) ? b : a));
  if (me.active && bustIn3(me.hand, left) < 0.2 && harm(best) < 3) return me.id;
  return best.id;
}

/** Who a computer gives a spare Second Chance to: the one still in, without one, least likely to win; none, discarded. */
export function pickSecond(others: F7Player[]): string | null {
  const can = others.filter((p) => p.active && !p.hand.second);
  if (!can.length) return null;
  return can.reduce((a, b) => (standing(b) < standing(a) ? b : a)).id;
}

// ---- The table ----

/** How a game reads the table: which decks are Flip 7's, each card's name, and each deck's card size. */
export interface F7Game {
  decks: Set<string>;
  nameOf: (c: SandboxCard) => string | undefined;
  size: CardSize;
  random?: () => number;
}

/** What happened at a step, with the table as it is then. */
export interface F7Frame {
  table: SandboxTable;
  say: string;
}

/** Every seat, in the order they were added. */
export const seatsOf = (t: SandboxTable) => (t.pieces ?? []).filter((p): p is TablePiece & { flip7: Flip7Seat } => p.kind === 'zone' && !!p.flip7);

/** Whether a table has a Flip 7 deck's cards on it. */
export const hasFlip7 = (t: SandboxTable, g: Pick<F7Game, 'decks'>) => t.stacks.some((s) => s.cards.some((c) => g.decks.has(c.deckId)));

/** The stacks lying in a seat. */
const inSeat = (t: SandboxTable, seat: TablePiece) => t.stacks.filter((s) => zoneAt(t, s.x, s.y)?.id === seat.id);
/** The stacks in no seat. */
const outside = (t: SandboxTable) => {
  const seats = new Set(seatsOf(t).map((s) => s.id));
  return t.stacks.filter((s) => {
    const z = zoneAt(t, s.x, s.y);
    return !z || !seats.has(z.id);
  });
};
const ofGame = (s: SandboxStack, g: F7Game) => s.cards.length > 0 && s.cards.every((c) => g.decks.has(c.deckId));
const biggest = (stacks: SandboxStack[]) => stacks.reduce<SandboxStack | null>((a, b) => (!a || b.cards.length > a.cards.length ? b : a), null);

/** The draw pile: the biggest face-down stack of Flip 7 cards in no seat. */
export const drawPile = (t: SandboxTable, g: F7Game) => biggest(outside(t).filter((s) => ofGame(s, g) && !s.cards[s.cards.length - 1].faceUp));
/** The discard pile: the biggest face-up stack of Flip 7 cards in no seat. */
const discardPile = (t: SandboxTable, g: F7Game) => biggest(outside(t).filter((s) => ofGame(s, g) && s.cards[s.cards.length - 1].faceUp));

/** What's left in the draw pile (as anyone counting the cards played would know: not its order). */
export const cardsLeft = (t: SandboxTable, g: F7Game): F7Card[] =>
  (drawPile(t, g)?.cards ?? []).map((c) => f7Card(g.nameOf(c))).filter((c): c is F7Card => !!c);

/** A seat's cards, each read. */
const seatCards = (t: SandboxTable, seat: TablePiece, g: F7Game) =>
  inSeat(t, seat).flatMap((s) => s.cards.map((c) => ({ iid: c.iid, card: f7Card(g.nameOf(c)) })));

/** How a seat stands: out by choice (or as set), or by its cards (a Freeze, a number twice, seven numbers). */
function seatOut(seat: Flip7Seat, h: F7Hand): Flip7Seat['out'] {
  if (seat.out) return seat.out;
  if (isBust(h)) return 'busted';
  if (hasSeven(h)) return 'flip7';
  if (h.freeze) return 'frozen';
  return undefined;
}

/** Each player's total on the score pad, by name. */
function totals(t: SandboxTable): Map<string, number> {
  const pad = (t.pieces ?? []).find((p) => p.kind === 'score');
  if (!pad) return new Map();
  const cols = scoreColumns(pad);
  return new Map(scoreNames(pad).map((n, i) => [n, cols[i]?.total ?? 0]));
}

/** Every seat's player as they stand. */
export function playersOf(t: SandboxTable, g: F7Game): F7Player[] {
  const sums = totals(t);
  return seatsOf(t).map((seat) => {
    const hand = handOf(seatCards(t, seat, g));
    return {
      id: seat.id,
      name: seat.flip7.name,
      cpu: !!seat.flip7.cpu,
      hand,
      score: roundScore(hand),
      total: sums.get(seat.flip7.name) ?? 0,
      active: !seatOut(seat.flip7, hand),
    };
  });
}

/** Whether the round's over: someone has seven numbers, or no one's still in. */
export function roundOver(t: SandboxTable, g: F7Game): boolean {
  const seats = seatsOf(t);
  if (!seats.length) return false;
  return seats.every((s) => seatOut(s.flip7, handOf(seatCards(t, s, g)))) || seats.some((s) => seatOut(s.flip7, handOf(seatCards(t, s, g))) === 'flip7');
}

const OUT_WORDS: Record<NonNullable<Flip7Seat['out']>, string> = { stayed: 'Stayed', frozen: 'Frozen', busted: 'Bust', flip7: 'Flip 7!' };
/** A seat's label: its player's name, and how they stand once out. */
const seatLabel = (s: Flip7Seat) => (s.out ? `${s.name} · ${OUT_WORDS[s.out]}` : s.name);

/** A seat's standing changed (its label with it). */
export function setSeat(t: SandboxTable, id: string, changes: Partial<Flip7Seat>): SandboxTable {
  const seat = seatsOf(t).find((s) => s.id === id);
  if (!seat) return t;
  const flip7 = { ...seat.flip7, ...changes };
  return setPiece(t, id, { flip7, label: seatLabel(flip7) });
}

/** The places a seat lines its cards up in (as a zone that lines up cards does: see zoneCellAt), in reading order. */
function seatCells(seat: TablePiece, card: { w: number; h: number }) {
  const { w, h } = pieceSizeOf(seat);
  const stepX = card.w + ZONE_GAP;
  const stepY = card.h + ZONE_GAP;
  const cols = Math.max(1, Math.floor((w - ZONE_GAP) / stepX));
  const rows = Math.max(1, Math.floor((h - ZONE_GAP) / stepY));
  const left = seat.x - ((cols - 1) * stepX) / 2;
  const top = seat.y - ((rows - 1) * stepY) / 2;
  return Array.from({ length: cols * rows }, (_, i) => ({ x: Math.round(left + (i % cols) * stepX), y: Math.round(top + Math.floor(i / cols) * stepY) }));
}

let made = 0;
const newId = () => `f7${Date.now().toString(36)}${(made++).toString(36)}`;

/** A card put face up in a seat's first free place (every place taken: on the last). */
function putInSeat(t: SandboxTable, seatId: string, card: SandboxCard, g: F7Game): SandboxTable {
  const seat = (t.pieces ?? []).find((p) => p.id === seatId);
  if (!seat) return t;
  const up = { ...card, faceUp: true };
  const cells = seatCells(seat, cardSizeOf(up, g.size));
  const taken = (c: { x: number; y: number }) => t.stacks.find((s) => Math.hypot(s.x - c.x, s.y - c.y) < 2);
  const free = cells.find((c) => !taken(c));
  if (free) return { ...t, stacks: [...t.stacks, { id: newId(), x: free.x, y: free.y, angle: 0, cards: [up] }] };
  const last = taken(cells[cells.length - 1])!;
  return { ...t, stacks: t.stacks.map((s) => (s.id === last.id ? { ...s, cards: [...s.cards, up] } : s)) };
}

/** A card taken off the table, wherever it is (its stack gone once empty). */
function takeCard(t: SandboxTable, iid: string): { table: SandboxTable; card: SandboxCard | null } {
  for (const s of t.stacks) {
    const card = s.cards.find((c) => c.iid === iid);
    if (!card) continue;
    const rest = s.cards.filter((c) => c.iid !== iid);
    const stacks = rest.length ? t.stacks.map((x) => (x.id === s.id ? { ...x, cards: rest } : x)) : t.stacks.filter((x) => x.id !== s.id);
    return { table: { ...t, stacks }, card };
  }
  return { table: t, card: null };
}

/** Cards put face up on the discard pile (one made beside the draw pile, if there's none). */
function discard(t: SandboxTable, cards: SandboxCard[], g: F7Game): SandboxTable {
  if (!cards.length) return t;
  const up = cards.map((c) => ({ ...c, faceUp: true }));
  const pile = discardPile(t, g);
  if (pile) return { ...t, stacks: t.stacks.map((s) => (s.id === pile.id ? { ...s, cards: [...s.cards, ...up] } : s)) };
  const from = drawPile(t, g);
  const w = cardSizeOf(up[0], g.size).w;
  const at = from ? { x: Math.min(TABLE_W, from.x + w + 40), y: from.y } : { x: TABLE_W / 2, y: TABLE_H / 2 };
  return { ...t, stacks: [...t.stacks, { id: newId(), ...at, angle: 0, cards: up }] };
}

/** A card moved from wherever it is into a seat. */
function giveCard(t: SandboxTable, iid: string, seatId: string, g: F7Game): SandboxTable {
  const { table, card } = takeCard(t, iid);
  return card ? putInSeat(table, seatId, card, g) : t;
}

/** The draw pile's top card, taken (the discard pile shuffled into a new draw pile first, if it's run out). */
function drawTop(t: SandboxTable, g: F7Game): { table: SandboxTable; card: SandboxCard | null; shuffled: boolean } {
  let table = t;
  let pile = drawPile(table, g);
  let wasShuffled = false;
  if (!pile) {
    const used = discardPile(table, g);
    if (!used) return { table, card: null, shuffled: false };
    const cards = shuffled(used.cards, g.random).map((c) => ({ ...c, faceUp: false }));
    table = { ...table, stacks: table.stacks.map((s) => (s.id === used.id ? { ...s, cards } : s)) };
    pile = { ...used, cards };
    wasShuffled = true;
  }
  const card = pile.cards[pile.cards.length - 1];
  return { ...takeCard(table, card.iid), shuffled: wasShuffled };
}

/** A card's name, to say. */
function cardWords(c: F7Card | null): string {
  if (!c) return 'a card';
  if (c.t === 'num') return `a ${c.n}`;
  if (c.t === 'plus') return `+${c.n}`;
  if (c.t === 'x2') return 'x2';
  if (c.t === 'freeze') return 'Freeze';
  if (c.t === 'flip3') return 'Flip Three';
  return 'Second Chance';
}

/**
 * A computer's turn: a Flip Three given to it first (its three cards); otherwise it draws a card or stays. Every
 * step a frame. None if it isn't a computer still in, or the round's over.
 */
export function cpuTurn(start: SandboxTable, seatId: string, g: F7Game): F7Frame[] {
  const frames: F7Frame[] = [];
  let t = start;
  const seatOf = (id: string) => seatsOf(t).find((s) => s.id === id);
  const nameOf = (id: string) => seatOf(id)?.flip7.name ?? 'Someone';
  const show = (say: string) => frames.push({ table: t, say });
  const view = (id: string) => {
    const all = playersOf(t, g);
    return { me: all.find((p) => p.id === id)!, others: all.filter((p) => p.id !== id), left: cardsLeft(t, g) };
  };
  const stillIn = (id: string) => {
    const v = view(id);
    return !!v.me?.active && !roundOver(t, g);
  };

  // Three cards, one after the other: stopped once out (bust, frozen, seven numbers) or the round's over. A Freeze
  // or Flip Three among them is settled there and then, before the rest.
  const flipThree = (id: string) => {
    for (let i = 0; i < 3 && stillIn(id); i++) draw(id);
  };

  // What a card just drawn into a seat does.
  const settle = (id: string, iid: string, card: F7Card | null) => {
    const name = nameOf(id);
    const { me, others, left } = view(id);
    if (!card) return;
    if (card.t === 'num') {
      if (isBust(me.hand)) {
        if (me.hand.second) {
          // The Second Chance and the number it saves from go to the discard pile.
          const seat = seatOf(id)!;
          const chance = inSeat(t, seat).flatMap((s) => s.cards).find((c) => f7Card(g.nameOf(c))?.t === 'second');
          const { table, card: dup } = takeCard(t, iid);
          const taken = chance ? takeCard(table, chance.iid) : { table, card: null };
          t = discard(taken.table, [dup, taken.card].filter((c): c is SandboxCard => !!c), g);
          show(`${name} uses Second Chance`);
        } else {
          t = setSeat(t, id, { out: 'busted' });
          show(`${name} busts`);
        }
      } else if (hasSeven(me.hand)) {
        t = setSeat(t, id, { out: 'flip7' });
        show(`${name} flips 7!`);
      }
      return;
    }
    if (card.t === 'second' && me.hand.second > 1) {
      const to = pickSecond(others);
      if (to) {
        t = giveCard(t, iid, to, g);
        show(`${name} gives Second Chance to ${nameOf(to)}`);
      } else {
        const { table, card: c } = takeCard(t, iid);
        t = c ? discard(table, [c], g) : table;
        show(`${name} discards Second Chance`);
      }
      return;
    }
    if (card.t === 'freeze') {
      const to = pickFreeze(me, others, left);
      if (to !== id) t = giveCard(t, iid, to, g);
      t = setSeat(t, to, { out: 'frozen' });
      show(to === id ? `${name} freezes itself` : `${name} freezes ${nameOf(to)}`);
      return;
    }
    if (card.t === 'flip3') {
      const to = pickFlip3(me, others, left);
      if (to !== id) t = giveCard(t, iid, to, g);
      const target = seatOf(to)!;
      if (target.flip7.cpu) {
        t = setSeat(t, to, { played: [...(target.flip7.played ?? []), iid] });
        show(to === id ? `${name} flips three` : `${name} gives Flip Three to ${nameOf(to)}`);
        flipThree(to);
      } else show(`${name} gives Flip Three to ${nameOf(to)}`);
    }
  };

  // One card from the draw pile, face up into a seat, and what it does.
  const draw = (id: string) => {
    const got = drawTop(t, g);
    if (!got.card) {
      show('No cards left');
      return;
    }
    if (got.shuffled) {
      // (The discard pile turned over and shuffled, its top card not yet drawn.)
      t = { ...got.table, stacks: [...got.table.stacks] };
      show('The discard pile is shuffled');
    }
    t = putInSeat(got.table, id, got.card, g);
    const card = f7Card(g.nameOf(got.card));
    show(`${nameOf(id)} draws ${cardWords(card)}`);
    settle(id, got.card.iid, card);
  };

  const seat = seatOf(seatId);
  if (!seat?.flip7.cpu || !stillIn(seatId)) return frames;
  // A Flip Three someone gave it, not yet played: its three cards.
  const owed = view(seatId).me.hand.flip3.filter((iid) => !(seat.flip7.played ?? []).includes(iid));
  if (owed.length) {
    t = setSeat(t, seatId, { played: [...(seat.flip7.played ?? []), ...owed] });
    show(`${seat.flip7.name} flips three`);
    flipThree(seatId);
    return frames;
  }
  const { me, others, left } = view(seatId);
  if (!wantsHit(me, others, left)) {
    t = setSeat(t, seatId, { out: 'stayed' });
    show(`${seat.flip7.name} stays with ${me.score}`);
    return frames;
  }
  draw(seatId);
  return frames;
}

/** The score pad (the table's first). */
const padOf = (t: SandboxTable) => (t.pieces ?? []).find((p) => p.kind === 'score');

/**
 * A seat added, for a computer (up to three) or a person: a zone big enough for a round's cards, named in its
 * middle, below the last seat (or the draw pile); and a column on the score pad for it (a pad made if there's none).
 * A person's takes a name on the pad no seat has yet. None if there's no room for it.
 */
export function addSeat(t: SandboxTable, g: F7Game, cpu: boolean, id: string, padId: string): SandboxTable | null {
  const seats = seatsOf(t);
  if (cpu && seats.filter((s) => s.flip7.cpu).length >= FLIP7_CPUS) return null;
  const pad = padOf(t);
  const padNames = pad ? scoreNames(pad) : [];
  const used = new Set(seats.map((s) => s.flip7.name));
  const numbered = (word: string) => {
    let k = 1;
    while (used.has(`${word} ${k}`)) k++;
    return `${word} ${k}`;
  };
  const name = cpu ? numbered('Computer') : (padNames.find((n) => !used.has(n) && !/^Computer \d+$/.test(n)) ?? numbered('Player'));
  if (pad && !padNames.includes(name) && padNames.length >= SCORE_MAX_PLAYERS) return null;
  const pile = drawPile(t, g);
  const deckId = pile?.cards[0]?.deckId ?? [...g.decks][0];
  const card = deckId ? g.size(deckId) : { w: 100, h: 140 };
  const w = SEAT_COLS * (card.w + ZONE_GAP) + ZONE_GAP;
  const h = SEAT_ROWS * (card.h + ZONE_GAP) + ZONE_GAP;
  const last = seats[seats.length - 1];
  const x = Math.round(Math.min(TABLE_W - w / 2, Math.max(w / 2, last?.x ?? pile?.x ?? TABLE_W / 2)));
  const below = last ? last.y + pieceSizeOf(last).h / 2 : (pile?.y ?? TABLE_H / 2 - h) + card.h / 2;
  const y = Math.round(Math.min(TABLE_H - h / 2, below + 60 + h / 2));
  const zone: TablePiece = { ...newPiece('zone', id, { x, y }), w, h, label: name, labelAlign: 'center', grid: true, flip7: { name, ...(cpu ? { cpu: true } : {}) } };
  let next = addPiece(t, zone);
  if (!pad) {
    const at = { x: Math.round(Math.min(TABLE_W - 200, x + w / 2 + 260)), y: Math.round(pile?.y ?? y) };
    next = addPiece(next, { ...newPiece('score', padId, at), names: [name], scores: [] });
  } else if (!padNames.includes(name)) next = setPiece(next, pad.id, { names: [...padNames, name] });
  return next;
}

/**
 * A new round: each seat's points this round written on the score pad (bust, none), every seat's cards to the
 * discard pile, and every seat back in. Gives the table, and who's won (the most, at 200 or more), if anyone.
 */
export function newRound(t: SandboxTable, g: F7Game): { table: SandboxTable; winner: string | null } {
  const players = playersOf(t, g);
  let next = t;
  let pad = padOf(next);
  if (pad) {
    let names = scoreNames(pad);
    for (const p of players) if (!names.includes(p.name) && names.length < SCORE_MAX_PLAYERS) names = [...names, p.name];
    const scores = [...(pad.scores ?? [])];
    for (const p of players) {
      const i = names.indexOf(p.name);
      if (i >= 0) scores.push({ player: i, points: p.score });
    }
    next = setPiece(next, pad.id, { names, scores });
    pad = padOf(next);
  }
  // Every seat's cards, gone to the discard pile.
  const cards = seatsOf(next).flatMap((s) => inSeat(next, s).flatMap((x) => x.cards));
  const held = new Set(cards.map((c) => c.iid));
  next = { ...next, stacks: next.stacks.filter((s) => !s.cards.some((c) => held.has(c.iid))) };
  next = discard(next, cards, g);
  for (const s of seatsOf(next)) next = setPiece(next, s.id, { flip7: { name: s.flip7.name, ...(s.flip7.cpu ? { cpu: true } : {}) }, label: s.flip7.name });
  let winner: string | null = null;
  if (pad) {
    const cols = scoreColumns(pad);
    const names = scoreNames(pad);
    let best = -Infinity;
    cols.forEach((c, i) => {
      if (c.total >= FLIP7_WIN && c.total > best) {
        best = c.total;
        winner = names[i];
      }
    });
  }
  return { table: next, winner };
}
