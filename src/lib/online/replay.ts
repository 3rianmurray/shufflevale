// Playing back what others did on an online table, move by move: worked out backward from the table as it is, with
// the moves the server kept (what each item was, and became). Pure logic here, so it can be tested.

import type { SandboxTable } from '../sandbox';
import { whatChanged } from './changes.ts';
import type { Changes } from './changes.ts';
import { fromItems } from './sync.ts';
import type { Items } from './sync.ts';

/** A move the server kept: whose (their seat), and what it changed. */
export interface Move {
  rev: number;
  seat: number;
  changes: { key: string; was: unknown; now: unknown }[];
}

/** One step of a replay: the table once it's made, what it changed, and whose it was. */
export interface Frame {
  table: SandboxTable;
  changes: Changes;
  seat: number;
}

export interface Replay {
  /** The table as it was before any of it. */
  start: SandboxTable;
  frames: Frame[];
}

/** More steps than this aren't played: just the latest. */
const MOST_STEPS = 60;

function put(items: Items, moves: Move['changes'], side: 'was' | 'now'): Items {
  const next = { ...items };
  for (const c of moves) {
    if (c[side] === null || c[side] === undefined) delete next[c.key];
    else next[c.key] = c[side];
  }
  return next;
}

/**
 * Others' moves, to play back on this player's table: `now` is the room's items as they are, `moves` all those made
 * from some time up to then, oldest first. Just the last run of others' moves (up to this player's own after it), if
 * `lastRun`. This player's own are made along the way, but aren't steps. Null if there's nothing to see.
 */
export function replayOf(local: SandboxTable, now: Items, moves: Move[], seat: number, lastRun = false): Replay | null {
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

  let from = 0;
  let to = moves.length;
  if (lastRun) {
    const seen = (i: number, mine: boolean) => shown[i].changed.length > 0 && (moves[i].seat === seat) === mine;
    while (to > 0 && !seen(to - 1, false)) to -= 1;
    from = to;
    while (from > 0 && !seen(from - 1, true)) from -= 1;
  }

  const frames: Frame[] = [];
  let first = from;
  for (let i = from; i < to; i++) {
    if (!shown[i].changed.length || moves[i].seat === seat) continue;
    if (!frames.length) first = i;
    const frame = { table: tableOf(after(i)), changes: shown[i], seat: moves[i].seat };
    // Something in place changed again and again (a counter counted up): one step.
    const last = frames[frames.length - 1];
    const keys = (c: Changes) => c.changed.map((x) => x.key).join();
    const again = last && moves[i - 1]?.seat === frame.seat && keys(last.changes) === keys(frame.changes) && !last.changes.slides.length && !frame.changes.slides.length && !frame.changes.rolls.length;
    if (again && frame.changes.changed.every((c) => c.key.startsWith('p:') && !c.gone)) frames[frames.length - 1] = frame;
    else frames.push(frame);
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
