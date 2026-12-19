// A kit's pages: their order, and what each tool (dice, counters, score sheet, timer...) does.
import { rollDie } from './sandbox.ts';
import type { DiceTool, KitDie, KitTool, KitToolKind } from './types';

/** What each tool's called, on its tab and where it's chosen. */
export const TOOL_NAMES: Record<KitToolKind, string> = { dice: 'Dice', coin: 'Coin', counters: 'Counters', score: 'Score', timer: 'Timer' };

/** A new tool page. `newId` names it (and anything on it). */
export function newTool(kind: KitToolKind, newId: () => string): KitTool {
  const id = newId();
  switch (kind) {
    case 'dice':
      return { id, kind, dice: [newDie(newId(), 6)] };
    case 'coin':
      return { id, kind, value: 1 };
    case 'counters':
      return { id, kind, counters: [{ id: newId(), name: 'Counter 1', value: 0 }] };
    case 'score':
      return { id, kind, players: ['Player 1', 'Player 2'], rounds: [[0, 0]] };
    case 'timer':
      return { id, kind, seconds: 60 };
  }
}

/**
 * A kit's pages in order, by id: those in `order` as they're listed, then any it doesn't list (its decks, then its
 * tools), and none it no longer has.
 */
export function pageOrder(kit: { deckIds: string[]; tools?: { id: string }[]; order?: string[] }): string[] {
  const all = [...kit.deckIds, ...(kit.tools ?? []).map((t) => t.id)];
  return [...new Set([...(kit.order ?? []).filter((id) => all.includes(id)), ...all])];
}

/** The page at `from` moved to `to`. */
export function movePage(order: string[], from: number, to: number): string[] {
  if (from === to || from < 0 || to < 0 || from >= order.length || to >= order.length) return order;
  const rest = order.filter((_, i) => i !== from);
  return [...rest.slice(0, to), order[from], ...rest.slice(to)];
}

// ---- Dice ----

/** The kinds of die a dice page offers. */
export const KIT_DIE_SIDES = [4, 6, 8, 10, 12, 20];
/** The most dice on one page: they still fit, big enough to tap. */
export const MAX_KIT_DICE = 20;

const newDie = (id: string, sides: number): KitDie => ({ id, sides, value: sides, angle: 0 });

export function addDie(page: DiceTool, id: string, sides: number): DiceTool {
  if (page.dice.length >= MAX_KIT_DICE) return page;
  return { ...page, dice: [...page.dice, newDie(id, sides)] };
}

/** Takes away the picked-out dice. */
export function removeSelected(page: DiceTool): DiceTool {
  return { ...page, dice: page.dice.filter((d) => !d.selected) };
}

export function toggleSelect(page: DiceTool, id: string): DiceTool {
  return { ...page, dice: page.dice.map((d) => (d.id === id ? { ...d, selected: !d.selected } : d)) };
}

/** The dice a roll throws: just `only`, if one's named; else those picked out, or all of them when none are. */
export function rollTargets(page: DiceTool, only?: string): KitDie[] {
  if (only) return page.dice.filter((d) => d.id === only);
  const picked = page.dice.filter((d) => d.selected);
  return picked.length ? picked : page.dice;
}

export function rollKit(page: DiceTool, random: () => number = Math.random, only?: string): DiceTool {
  const thrown = new Set(rollTargets(page, only).map((d) => d.id));
  return {
    ...page,
    dice: page.dice.map((d) => (thrown.has(d.id) ? { ...d, value: rollDie(d.sides, random), angle: Math.round(random() * 360) % 360 } : d)),
  };
}

/**
 * Somewhere for each of `count` dice of `size` to come to rest in an area `width` × `height`: each as far as can be
 * found from the `others` lying there and from those placed before it.
 */
export function scatter(
  count: number,
  others: { x: number; y: number }[],
  width: number,
  height: number,
  size: number,
  random: () => number = Math.random,
): { x: number; y: number }[] {
  const taken = [...others];
  const edge = size * 0.75;
  return Array.from({ length: count }, () => {
    let best = { x: width / 2, y: height / 2 };
    let room = -1;
    // A handful of throws of each; the first with room to spare, else the roomiest.
    for (let i = 0; i < 60 && room < size * 1.35; i++) {
      const spot = { x: edge + random() * Math.max(0, width - edge * 2), y: edge + random() * Math.max(0, height - edge * 2) };
      const clear = Math.min(...taken.map((o) => Math.hypot(o.x - spot.x, o.y - spot.y)), Infinity);
      if (clear > room) [best, room] = [spot, clear];
    }
    taken.push(best);
    return best;
  });
}

type Spot = { x: number; y: number };

/** How near its page's edge a loose die's middle can be, as a share of its size. */
const DIE_EDGE = 0.6;
/** How far apart two dice's middles are kept, side to side or up and down, as a share of their size (as on a table). */
const DIE_APART = 64 / 60;

/** A loose die kept on its page, clear of the edges. */
export const onPage = (p: Spot, size: number, width: number, height: number): Spot => ({
  x: Math.min(width - size * DIE_EDGE, Math.max(size * DIE_EDGE, p.x)),
  y: Math.min(height - size * DIE_EDGE, Math.max(size * DIE_EDGE, p.y)),
});

/**
 * The nearest place to `want` where a die lies on none of the `others`, or none if the page has no room. That's
 * always level with where it's wanted, or up against another die or the page's edge, so only those are tried.
 */
export function clearSpot(want: Spot, others: Spot[], size: number, width: number, height: number): Spot | null {
  const near = others.length ? size * DIE_APART : 0;
  const start = onPage(want, size, width, height);
  // (A hair's give, for places kept as shares of the page.)
  const clear = (p: Spot) => others.every((o) => Math.abs(o.x - p.x) > near - 0.01 || Math.abs(o.y - p.y) > near - 0.01);
  if (clear(start)) return start;
  const edge = size * DIE_EDGE;
  const within = (n: number, most: number) => n >= edge && n <= most - edge;
  const xs = [start.x, ...others.flatMap((o) => [o.x - near, o.x + near])].filter((x) => within(x, width));
  const ys = [start.y, ...others.flatMap((o) => [o.y - near, o.y + near])].filter((y) => within(y, height));
  let best: Spot | null = null;
  let least = Infinity;
  for (const x of xs) {
    for (const y of ys) {
      const far = Math.hypot(x - start.x, y - start.y);
      if (far < least && clear({ x, y })) [best, least] = [{ x, y }, far];
    }
  }
  return best;
}

/** Each of `spots` in turn, moved only as far as it must to lie on none before it, nor on the `others`; none if they can't all fit. */
export function settleDice(spots: Spot[], others: Spot[], size: number, width: number, height: number): Spot[] | null {
  const placed: Spot[] = [];
  for (const want of spots) {
    const spot = clearSpot(want, [...others, ...placed], size, width, height);
    if (!spot) return null;
    placed.push(spot);
  }
  return placed;
}

export const diceTotal =(page: DiceTool) => page.dice.reduce((sum, d) => sum + d.value, 0);

/**
 * Where `count` dice lie in an area `width` × `height`: each die's middle, and its size, as big as they can be
 * in even rows (a short last row is centered).
 */
export function diceGrid(count: number, width: number, height: number, biggest = 130): { size: number; at: { x: number; y: number }[] } {
  if (count < 1 || width <= 0 || height <= 0) return { size: 0, at: [] };
  let best = { cols: 1, cell: 0 };
  for (let cols = 1; cols <= count; cols++) {
    const cell = Math.min(width / cols, height / Math.ceil(count / cols));
    if (cell > best.cell) best = { cols, cell };
  }
  const { cols, cell } = best;
  const rows = Math.ceil(count / cols);
  // Room between them: a die takes this much of its square.
  const size = Math.min(biggest, cell * 0.68);
  const step = Math.min(cell, biggest * 1.45);
  const top = (height - rows * step) / 2;
  const at = Array.from({ length: count }, (_, i) => {
    const row = Math.floor(i / cols);
    const inRow = row === rows - 1 ? count - row * cols : cols;
    return { x: (width - inRow * step) / 2 + (i % cols) * step + step / 2, y: top + row * step + step / 2 };
  });
  return { size, at };
}

// ---- Counters ----

export const MAX_COUNTERS = 8;

// ---- Score sheet ----

export const MAX_PLAYERS = 6;
type Score = Extract<KitTool, { kind: 'score' }>;

export const scoreTotals = (s: Score) => s.players.map((_, p) => s.rounds.reduce((sum, r) => sum + (r[p] ?? 0), 0));
export const addPlayer = (s: Score): Score =>
  s.players.length >= MAX_PLAYERS ? s : { ...s, players: [...s.players, `Player ${s.players.length + 1}`], rounds: s.rounds.map((r) => [...r, 0]) };
export const removePlayer = (s: Score): Score =>
  s.players.length <= 1 ? s : { ...s, players: s.players.slice(0, -1), rounds: s.rounds.map((r) => r.slice(0, -1)) };
export const addRound = (s: Score): Score => ({ ...s, rounds: [...s.rounds, s.players.map(() => 0)] });
export const removeRound = (s: Score): Score => (s.rounds.length <= 1 ? s : { ...s, rounds: s.rounds.slice(0, -1) });
export const setScore = (s: Score, round: number, player: number, value: number): Score => ({
  ...s,
  rounds: s.rounds.map((r, i) => (i === round ? r.map((v, p) => (p === player ? value : v)) : r)),
});

// ---- Timer ----

type TimerTool = Extract<KitTool, { kind: 'timer' }>;

/** Seconds still to go. */
export const timeLeft = (t: TimerTool, now: number) => (t.endsAt !== undefined ? Math.max(0, (t.endsAt - now) / 1000) : (t.left ?? t.seconds));
export const startTimer = (t: TimerTool, now: number): TimerTool => ({ id: t.id, kind: 'timer', seconds: t.seconds, endsAt: now + (timeLeft(t, now) || t.seconds) * 1000 });
export const pauseTimer = (t: TimerTool, now: number): TimerTool => ({ id: t.id, kind: 'timer', seconds: t.seconds, left: timeLeft(t, now) });
/** Back to the start, set to `seconds` (1 second to 999 minutes). */
export const setTimer = (t: TimerTool, seconds: number): TimerTool => ({ id: t.id, kind: 'timer', seconds: Math.min(999 * 60, Math.max(1, seconds)) });

/** A typed time in seconds: "2:30" is minutes and seconds (":45" too), a number alone is minutes. Else none. */
export function parseTime(text: string): number | null {
  const found = /^\s*(\d{0,3})(?:[:.](\d{1,2}))?\s*$/.exec(text);
  if (!found || (!found[1] && !found[2])) return null;
  return Number(found[1] || 0) * 60 + Number(found[2] ?? 0) || null;
}
