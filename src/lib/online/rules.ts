// An online table's rules: what its guests can do, set by the host. Only what's been changed is kept (none: the
// usual). They keep a game tidy, rather than stop a cheat: each phone keeps to them itself.
// Pure logic here, so it can be tested.

import { bagItems, itemLook, staysPut } from '../sandbox.ts';
import type { BagItem, SandboxCard, SandboxTable, TablePiece } from '../sandbox.ts';
import { canonical } from './sync.ts';

export interface OnlineRules {
  /** No hands at all. */
  handsOff?: boolean;
  /** Everyone sees everyone's hands (not just how many cards they hold). */
  handsVisible?: boolean;
  /** Everyone can move the cards in everyone's hands. */
  handsOpen?: boolean;
  /** Guests can't look through decks. */
  noSearch?: boolean;
  /** Guests can't put things on the table or take them off it (but dice). */
  noAdd?: boolean;
  /** Guests can't unlock what's locked. */
  noUnlock?: boolean;
  /** Guests can't change how what's locked looks, or take it off (they can still play with it: draw, roll, count). */
  noEditLocked?: boolean;
  /** Guests can clear the table, and gather its decks. */
  clear?: boolean;
  /** Guests can't look at face-down cards (see Live's peek). */
  noPeek?: boolean;
  /** Players take turns. */
  turns?: boolean;
  /** The seats in the order they take turns (those left out come after). */
  order?: number[];
  /** Nobody new can join. */
  closed?: boolean;
  /** The seats of the guests who can do all the host can (but end the table, remove players, or let others do this). */
  hosts?: number[];
}

/** Rules with a change made, what's back to the usual left out. */
export function withRules(rules: OnlineRules, change: OnlineRules): OnlineRules {
  const next = { ...rules, ...change };
  return Object.fromEntries(Object.entries(next).filter(([, v]) => (Array.isArray(v) ? v.length : v)));
}

/** Seats in the order they take turns. */
export function inTurnOrder(rules: OnlineRules, seats: number[]): number[] {
  const order = rules.order ?? [];
  const at = (s: number) => (order.includes(s) ? order.indexOf(s) : order.length + s);
  return [...seats].sort((a, b) => at(a) - at(b));
}

/** Whose turn it is of those playing: `turnOf`, or whoever's next if they've gone (or the first, to begin with). */
export function turnAmong(rules: OnlineRules, players: number[], turnOf: number | undefined): number {
  const order = inTurnOrder(rules, players);
  if (turnOf === undefined || players.includes(turnOf)) return turnOf ?? order[0];
  const all = inTurnOrder(rules, [...players, turnOf]);
  return all[(all.indexOf(turnOf) + 1) % all.length];
}

/** Whether a hand's cards are all still there, as they were and in the same order (others may have come). */
function keptWhole(was: SandboxCard[], now: SandboxCard[]) {
  let at = 0;
  for (const c of now) if (at < was.length && c.iid === was[at].iid && c.faceUp === was[at].faceUp) at += 1;
  return at === was.length;
}

/** How many of each thing a table has (dice aside), in its stacks, hands and bags. */
function inventory(t: SandboxTable): Map<string, number> {
  const all = new Map<string, number>();
  const count = (i: BagItem) => {
    if (i.piece?.kind === 'die') return;
    const key = kindOf(i);
    all.set(key, (all.get(key) ?? 0) + 1);
    if (i.piece?.kind === 'bag') bagItems(i.piece).forEach(count);
  };
  for (const s of t.stacks) for (const card of s.cards) count({ card });
  for (const h of t.hands) for (const card of h) count({ card });
  for (const piece of t.pieces ?? []) count({ piece });
  return all;
}

/** What a thing counts as: that very card, or (as a piece can be recolored, and so on) that kind of piece. */
const kindOf = (i: BagItem) => (i.card ? itemLook(i) : `piece:${i.piece!.kind}`);

/** Why a guest can't make a move, or null if they can. */
export function notAllowed(rules: OnlineRules, seat: number, was: SandboxTable, now: SandboxTable): string | null {
  if (!rules.handsOpen && was.hands !== now.hands && was.hands.some((h, i) => i !== seat && h !== now.hands[i] && !keptWhole(h, now.hands[i]))) {
    return 'That’s another player’s hand';
  }
  if (rules.noUnlock && unlocks(was, now)) return 'Only the host can unlock that';
  if (rules.noEditLocked && editsLocked(was, now)) return EDIT_LOCKED;
  if (rules.noAdd) {
    const before = inventory(was);
    const after = inventory(now);
    // (What a supply gives out comes and goes as it likes.)
    for (const p of was.pieces ?? []) {
      if (!p.supply) continue;
      before.delete(kindOf(p.supply));
      after.delete(kindOf(p.supply));
    }
    const keys = new Set([...before.keys(), ...after.keys()]);
    for (const k of keys) if (before.get(k) !== after.get(k)) return (before.get(k) ?? 0) < (after.get(k) ?? 0) ? 'Only the host can add items' : 'Only the host can take items off';
  }
  return null;
}

/** Why a guest can't change something that's locked. */
export const EDIT_LOCKED = 'Only the host can edit locked items';

/** What changes about a piece as it's played with (or as it's locked, which is another rule's). */
const PLAYED = ['x', 'y', 'value', 'endsAt', 'left', 'items', 'cards', 'rolled', 'scores', 'scroll', 'over', 'locked', 'group'];
/** (A card spot fits its cards by itself, and a die's turned by rolling.) */
const playedOf = (p: TablePiece) => [...PLAYED, ...(p.kind === 'spot' ? ['w', 'h'] : p.kind === 'die' ? ['angle'] : [])];
const looks = (p: TablePiece) => {
  const played = playedOf(p);
  return canonical(Object.fromEntries(Object.entries(p).filter(([k]) => !played.includes(k))));
};

function editsLocked(was: SandboxTable, now: SandboxTable): boolean {
  if (was.pieces !== now.pieces) {
    const later = new Map((now.pieces ?? []).map((p) => [p.id, p]));
    const edited = (p: TablePiece) => {
      const then = later.get(p.id);
      return then !== p && staysPut(was, p) && (!then || looks(then) !== looks(p));
    };
    if ((was.pieces ?? []).some(edited)) return true;
  }
  if (was.stacks === now.stacks) return false;
  const later = new Map(now.stacks.map((s) => [s.id, s]));
  const trashed = new Set((now.trash ?? []).map((c) => c.iid));
  return was.stacks.some((s) => {
    const then = later.get(s.id);
    return then !== s && staysPut(was, s) && (then ? then.angle !== s.angle : s.cards.some((c) => trashed.has(c.iid)));
  });
}

function unlocks(was: SandboxTable, now: SandboxTable): boolean {
  if (was.stacks === now.stacks && was.pieces === now.pieces && was.lockedGroups === now.lockedGroups) return false;
  const groups = was.lockedGroups ?? [];
  if (groups.some((g) => !now.lockedGroups?.includes(g))) return true;
  const later = new Map([...now.stacks, ...(now.pieces ?? [])].map((x) => [x.id, x]));
  return [...was.stacks, ...(was.pieces ?? [])].some((x) => {
    const then = later.get(x.id);
    if (!then) return false;
    return (x.locked && !then.locked) || (!!x.group && groups.includes(x.group) && then.group !== x.group);
  });
}
