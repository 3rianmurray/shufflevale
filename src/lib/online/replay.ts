// Playing back what others did on an online table, move by move: worked out backward from the table as it is, with
// the moves the server kept (what each item was, and became). Pure logic here, so it can be tested.

import type { SandboxTable } from '../sandbox';
import { whatChanged } from './changes.ts';
import type { Changes } from './changes.ts';
import { fromItems, griddedIn, undoneIn } from './sync.ts';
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
 * player's last `run` (those with no long pause between them), or `all` of everyone's, one's own too (to go through them
 * with the slider).
 */
export type Pick = { kind: 'latest' } | { kind: 'run'; seat: number } | { kind: 'all' };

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
  /** The move's revision, and when it was made. */
  rev: number;
  at?: number;
  /** It's a move undone, or made again. */
  undone?: 'undo' | 'redo';
  /** The things it laid out in a grid. */
  gridded?: string[];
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
  /**
   * It's gone through with the slider: the step it opens at (-1 before the first), and when it was opened. If `play`,
   * it plays on from there by itself (and, if `close`, closes at the end, unless it's been touched).
   */
  scrub?: { step: number; opened: number; play?: { close: boolean } };
}

/** More steps than this aren't played: just the latest. (With the slider, more.) */
const MOST_STEPS = 60;
const MOST_SCRUBBED = 500;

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
  const wanted = (m: Move) => pick?.kind === 'all' || (m.seat !== seat && (pick?.kind !== 'run' || m.seat === pick.seat));
  let steps = moves.flatMap((m, i) => (shown[i].changed.length && wanted(m) ? [i] : []));
  const at = (i: number) => moves[i].at ?? 0;
  if (pick && pick.kind !== 'all' && steps.length) {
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
    const frame: Frame = { table: tableOf(after(i)), changes: shown[i], seat: moves[i].seat, rev: moves[i].rev, at: moves[i].at };
    const gap = lastAt === undefined || moves[i].at === undefined ? undefined : moves[i].at! - lastAt;
    lastAt = moves[i].at;
    const undone = undoneIn(moves[i].changes.find((c) => c.key === 'u')?.now);
    if (undone) frame.undone = undone.redo ? 'redo' : 'undo';
    const gridded = griddedIn(moves[i].changes.find((c) => c.key === 'g')?.now);
    if (gridded) frame.gridded = gridded.keys;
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
  const skipped = Math.max(0, frames.length - (pick?.kind === 'all' ? MOST_SCRUBBED : MOST_STEPS));
  return { start: skipped ? frames[skipped - 1].table : tableOf(before[first]), frames: frames.slice(skipped) };
}

/**
 * Everyone's moves, to go through with the slider (a shake of the dice as one step). It opens at the step the list had,
 * if `rev` is one of its moves; or else just before what others have done since this player's last move.
 */
export function timelineOf(local: SandboxTable, now: Items, moves: Move[], seat: number, opened: number, rev?: number, play?: { close: boolean }): Replay | null {
  const all = replayOf(local, now, moves, seat, { kind: 'all' });
  if (!all) return null;
  const frames = oneShake(all.frames);
  let step: number;
  if (rev !== undefined) step = frames.filter((f) => f.rev <= rev).length - 1;
  else {
    // (-1, before them all, if this player's made none. At the end, if the last was theirs.)
    step = frames.map((f) => f.seat).lastIndexOf(seat);
  }
  return { start: all.start, frames, scrub: { step, opened, ...(play ? { play } : {}) } };
}

/** A shake of the dice as one step. */
function oneShake(frames: Frame[]): Frame[] {
  return frames.filter((_, i) => frames[i + 1]?.again === undefined).map((f) => ({ ...f, again: undefined }));
}

/** Others' moves played back with the slider, from before the first: it closes at the end, unless it's been touched. */
export function withSlider(replay: Replay, opened: number): Replay {
  return { start: replay.start, frames: oneShake(replay.frames), scrub: { step: -1, opened, play: { close: true } } };
}

/** Where a step happened, to look there. */
export function whereOf({ table, changes }: Frame): { x: number; y: number } | null {
  const c = changes.changed[0];
  if (!c) return null;
  if (c.gone) return c.from ?? null;
  const id = c.key.slice(2);
  return (c.key.startsWith('s:') ? table.stacks.find((s) => s.id === id) : table.pieces?.find((p) => p.id === id)) ?? c.from ?? null;
}
