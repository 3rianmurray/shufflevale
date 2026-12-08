// What's live on the online tables that are open (see live.ts): kept here, outside React, as it changes many times a
// second, and let go of by itself if the other phone goes quiet.
import { useMemo, useSyncExternalStore } from 'react';

import { newId } from '../id';
import { dragWithout, notYetDown } from './live';
import type { Drag, Live } from './live';
import type { SandboxTable } from '../sandbox';

export interface LiveTable {
  /** By seat. */
  drags: Record<number, Drag>;
  /** What each has let go of since, whose moves haven't come yet. */
  dropped: Record<number, Drag[]>;
  points: Record<number, { x: number; y: number }>;
  peeks: Record<number, string>;
  reactions: { id: string; seat: number; r: string; x?: number; y?: number }[];
}

const NONE: LiveTable = { drags: {}, dropped: {}, points: {}, peeks: {}, reactions: [] };
/** A drag (or pointing) not heard of for this long is over; one that's dropped is kept till the move comes, or this long. */
const QUIET_MS = 4000;
const DROP_MS = 1500;
/** A ring stays a moment once the finger's lifted. */
const POINTED_MS = 1200;
/** A peek's seen for at least this long, and at most that. */
const PEEK_MIN_MS = 3000;
const PEEK_MAX_MS = 60000;
export const REACTION_MS = 2200;

const tables = new Map<string, LiveTable>();
const listeners = new Set<() => void>();
const timers = new Map<string, ReturnType<typeof setTimeout>>();
const peekedAt = new Map<string, number>();

const get = (id: string) => tables.get(id) ?? NONE;
function set(id: string, change: Partial<LiveTable>) {
  tables.set(id, { ...get(id), ...change });
  listeners.forEach((l) => l());
}
function without<T>(all: Record<number, T>, seat: number): Record<number, T> {
  const { [seat]: _gone, ...rest } = all;
  return rest;
}
/** Does something later, unless it's put off again meanwhile. */
function later(key: string, ms: number, fn: () => void) {
  clearTimeout(timers.get(key));
  timers.set(key, setTimeout(fn, ms));
}

/** Tables where something's being carried here, so others' moves are waiting (see pauseOnline). */
const waiting = new Set<string>();
export function holdLive(id: string, on: boolean) {
  if (on) waiting.add(id);
  else waiting.delete(id);
}

const endDrag = (id: string, seat: number) => set(id, { drags: without(get(id).drags, seat) });
/** What's been let go of is shown there till its move comes (while moves wait, that's till they don't). */
const keepDropped = (id: string, seat: number) =>
  later(`${id}:${seat}:dropped`, DROP_MS, () => (waiting.has(id) ? keepDropped(id, seat) : set(id, { dropped: without(get(id).dropped, seat) })));
const endPoint = (id: string, seat: number) => set(id, { points: without(get(id).points, seat) });
const endPeek = (id: string, seat: number) => set(id, { peeks: without(get(id).peeks, seat) });

/** Shows what a player's doing. */
export function showLive(id: string, seat: number, live: Live) {
  const now = get(id);
  const key = `${id}:${seat}`;
  switch (live.k) {
    case 'drag':
      set(id, {
        drags: { ...now.drags, [seat]: { things: live.things, hide: live.hide } },
        ...(now.dropped[seat] ? { dropped: { ...now.dropped, [seat]: now.dropped[seat].flatMap((d) => dragWithout(d, live) ?? []) } } : {}),
      });
      return later(`${key}:drag`, QUIET_MS, () => endDrag(id, seat));
    case 'drop':
      if (!now.drags[seat]) return;
      set(id, { drags: without(now.drags, seat), dropped: { ...now.dropped, [seat]: [...(now.dropped[seat] ?? []), now.drags[seat]] } });
      return keepDropped(id, seat);
    case 'point':
      set(id, { points: { ...now.points, [seat]: { x: live.x, y: live.y } } });
      return later(`${key}:point`, QUIET_MS, () => endPoint(id, seat));
    case 'pointed':
      return later(`${key}:point`, POINTED_MS, () => endPoint(id, seat));
    case 'peek': {
      if (live.stack) {
        peekedAt.set(key, Date.now());
        set(id, { peeks: { ...now.peeks, [seat]: live.stack } });
        return later(`${key}:peek`, PEEK_MAX_MS, () => endPeek(id, seat));
      }
      return later(`${key}:peek`, Math.max(0, PEEK_MIN_MS - (Date.now() - (peekedAt.get(key) ?? 0))), () => endPeek(id, seat));
    }
    case 'react': {
      const reaction = { id: newId(), seat, r: live.r, x: live.x, y: live.y };
      // (One by their name at a time.)
      const others = now.reactions.filter((r) => r.seat !== seat || r.x !== undefined || live.x !== undefined).slice(-12);
      set(id, { reactions: [...others, reaction] });
      setTimeout(() => set(id, { reactions: get(id).reactions.filter((r) => r.id !== reaction.id) }), REACTION_MS);
    }
  }
}

/** What others were dragging that's moved, now their moves have come: those drags are done with. */
export function takeDrags(id: string, before: SandboxTable, after: SandboxTable): Drag[] {
  const { drags, dropped } = get(id);
  const down = [...Object.values(dropped).flat(), ...Object.values(drags)].filter((d) => !notYetDown(d, before, after));
  if (!down.length) return down;
  const left = <T>(all: Record<number, T>, keep: (d: T) => T | null) =>
    Object.fromEntries(Object.entries(all).flatMap(([seat, d]) => { const kept = keep(d); return kept ? [[seat, kept]] : []; })) as Record<number, T>;
  set(id, { drags: left(drags, (d) => (down.includes(d) ? null : d)), dropped: left(dropped, (all) => { const some = all.filter((d) => !down.includes(d)); return some.length ? some : null; }) });
  return down;
}

/** Nothing's live on a table any more. */
export function clearLive(id: string) {
  for (const [key, timer] of timers) {
    if (!key.startsWith(`${id}:`)) continue;
    clearTimeout(timer);
    timers.delete(key);
  }
  if (tables.delete(id)) listeners.forEach((l) => l());
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};
export const useLive = (id: string) => useSyncExternalStore(subscribe, () => get(id));

/**
 * What others are dragging, which isn't drawn where it was: cards (by iid), and stacks and pieces (`s:<id>`, `p:<id>`).
 * Redraws only when those change, not as they're moved.
 */
export function useDraggedAway(id: string): Set<string> {
  const ids = useSyncExternalStore(subscribe, () =>
    [...Object.values(get(id).drags), ...Object.values(get(id).dropped).flat()]
      .flatMap((d) => [...d.hide, ...d.things.map((t) => t.key).filter((k) => k !== 'c')])
      .join('\n'),
  );
  return useMemo(() => new Set(ids ? ids.split('\n') : []), [ids]);
}
