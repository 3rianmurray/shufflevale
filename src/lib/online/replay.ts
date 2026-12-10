// Playing back what others did on an online table, move by move: worked out backward from the table as it is, with
// the moves the server kept (what each item was, and became). Pure logic here, so it can be tested.

import type { SandboxTable } from '../sandbox';
import { whatChanged } from './changes.ts';
import type { Changes } from './changes.ts';
import { fromItems, undoneIn } from './sync.ts';
import type { Items } from './sync.ts';

/** A move the server kept: whose (their seat), and what it changed. */
export interface Move {
  rev: number;
  seat: number;
  changes: { key: string; was: unknown; now: unknown }[];
  /** When it was made. */
  at?: number;
}

/**
 * Which moves to play, if not all of them: the `latest` (those in the last few seconds up to the last one made), one
 * player's last `run` (those with no long pause between them), or those `moves` (by revision, chosen from the history:
 * whoever's they are).
 */
export type Pick = { kind: 'latest' } | { kind: 'run'; seat: number } | { kind: 'moves'; from: number; to: number };

/** How long that is, for both. */
const PICK_MS = 10000;

/** One step of a replay: the table once it's made, what it changed, and whose it was. */
export interface Frame {
  table: SandboxTable;
  changes: Changes;
  seat: number;
  /**
   * The same dice rolled again, right after the step before: how long after (ms). Played at that pace, cutting the last
   * tumble short as it was where it was done, and counted with that step as one.
   */
  again?: number;
  /** It's a move undone, or made again. */
  undone?: 'undo' | 'redo';
}

/** Rolled again within this long, it's all one shake of the dice. */
const SHAKE_MS = 1500;

/** The pieces a step rolls (flips, spins), if that's all it does. */
function rolledOnly({ rolls, slides, flights, shuffles, flipped, changed }: Changes): string | null {
  if (!rolls.length || slides.length || flights.length || shuffles.length || flipped) return null;
  const keys = rolls.map((r) => `p:${r.id}`);
  return changed.every((c) => keys.includes(c.key)) ? keys.sort().join() : null;
}

export interface Replay {
  /** The table as it was before any of it. */
  start: SandboxTable;
  frames: Frame[];
}

/** More steps than this aren't played: just the latest. */
const MOST_STEPS = 60;

export function put(items: Items, moves: Move['changes'], side: 'was' | 'now'): Items {
  const next = { ...items };
  for (const c of moves) {
    if (c[side] === null || c[side] === undefined) delete next[c.key];
    else next[c.key] = c[side];
  }
  return next;
}

/**
 * Others' moves, to play back on this player's table: `now` is the room's items as they are, `moves` all those made
 * from some time up to then, oldest first. Just some of them, if `pick`. This player's own (and any not picked) are
 * made along the way, but aren't steps. Null if there's nothing to see.
 */
export function replayOf(local: SandboxTable, now: Items, moves: Move[], seat: number, pick?: Pick): Replay | null {
  // Back to how it was before each move.
  const before: Items[] = [];
  let items = now;
  for (let i = moves.length - 1; i >= 0; i--) {
    items = put(items, moves[i].changes, 'was');
    before[i] = items;
  }
  const after = (i: number) => (i + 1 < moves.length ? before[i + 1] : now);

  // What each of them showed.
  const tables = new Map<Items, SandboxTable>();
  const tableOf = (it: Items) => {
    if (!tables.has(it)) tables.set(it, fromItems(local, it));
    return tables.get(it)!;
  };
  const shown = moves.map((_, i) => whatChanged(tableOf(before[i]), tableOf(after(i))));

  // The steps: others' moves there's something to see of.
  const wanted = (m: Move) =>
    pick?.kind === 'moves' ? m.rev >= pick.from && m.rev <= pick.to : m.seat !== seat && (pick?.kind !== 'run' || m.seat === pick.seat);
  let steps = moves.flatMap((m, i) => (shown[i].changed.length && wanted(m) ? [i] : []));
  const at = (i: number) => moves[i].at ?? 0;
  if (pick && pick.kind !== 'moves' && steps.length) {
    let from = steps.length - 1;
    const last = at(steps[from]);
    while (from > 0 && (pick.kind === 'latest' ? last : at(steps[from])) - at(steps[from - 1]) <= PICK_MS) from -= 1;
    steps = steps.slice(from);
  }

  const frames: Frame[] = [];
  const first = steps[0];
  /** When the last step's move was made. */
  let lastAt: number | undefined;
  for (const i of steps) {
    const frame: Frame = { table: tableOf(after(i)), changes: shown[i], seat: moves[i].seat };
    const gap = lastAt === undefined || moves[i].at === undefined ? undefined : moves[i].at! - lastAt;
    lastAt = moves[i].at;
    const undone = undoneIn(moves[i].changes.find((c) => c.key === 'u')?.now);
    if (undone) frame.undone = undone.redo ? 'redo' : 'undo';
    // Something in place changed again and again (a counter counted up): one step.
    const last = frames[frames.length - 1];
    const keys = (c: Changes) => c.changed.map((x) => x.key).join();
    const again = last && !frame.undone && !last.undone && moves[i - 1]?.seat === frame.seat && keys(last.changes) === keys(frame.changes) && !last.changes.slides.length && !frame.changes.slides.length && !frame.changes.rolls.length;
    if (again && frame.changes.changed.every((c) => c.key.startsWith('p:') && !c.gone)) frames[frames.length - 1] = frame;
    else {
      const dice = rolledOnly(frame.changes);
      if (dice && gap !== undefined && gap <= SHAKE_MS && last?.seat === frame.seat && rolledOnly(last.changes) === dice) frame.again = gap;
      frames.push(frame);
    }
  }
  if (!frames.length) return null;
  const skipped = Math.max(0, frames.length - MOST_STEPS);
  return { start: skipped ? frames[skipped - 1].table : tableOf(before[first]), frames: frames.slice(skipped) };
}

/** Where a step happened, to look there. */
export function whereOf({ table, changes }: Frame): { x: number; y: number } | null {
  const c = changes.changed[0];
  if (!c) return null;
  if (c.gone) return c.from ?? null;
  const id = c.key.slice(2);
  return (c.key.startsWith('s:') ? table.stacks.find((s) => s.id === id) : table.pieces?.find((p) => p.id === id)) ?? c.from ?? null;
}
