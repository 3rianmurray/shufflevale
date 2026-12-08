// What's live on the online tables that are open (see live.ts): kept here, outside React, as it changes many times a
// second, and let go of by itself if the other phone goes quiet.
import { useMemo, useSyncExternalStore } from 'react';

import { newId } from '../id';
import type { Drag, Live } from './live';

export interface LiveTable {
  /** By seat. */
  drags: Record<number, Drag & { dropped?: boolean }>;
  points: Record<number, { x: number; y: number }>;
  peeks: Record<number, string>;
  reactions: { id: string; seat: number; r: string; x?: number; y?: number }[];
}

const NONE: LiveTable = { drags: {}, points: {}, peeks: {}, reactions: [] };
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

const endDrag = (id: string, seat: number) => set(id, { drags: without(get(id).drags, seat) });
const endPoint = (id: string, seat: number) => set(id, { points: without(get(id).points, seat) });
const endPeek = (id: string, seat: number) => set(id, { peeks: without(get(id).peeks, seat) });

/** Shows what a player's doing. */
export function showLive(id: string, seat: number, live: Live) {
  const now = get(id);
  const key = `${id}:${seat}`;
  switch (live.k) {
    case 'drag':
      set(id, { drags: { ...now.drags, [seat]: { things: live.things, hide: live.hide } } });
      return later(`${key}:drag`, QUIET_MS, () => endDrag(id, seat));
    case 'drop':
      if (!now.drags[seat]) return;
      set(id, { drags: { ...now.drags, [seat]: { ...now.drags[seat], dropped: true } } });
      return later(`${key}:drag`, DROP_MS, () => endDrag(id, seat));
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

/** What a player was dragging, their move having come: it's done with (or shown again, if they're still at it). */
export function takeDrag(id: string, seat: number): Drag | undefined {
  const drag = get(id).drags[seat];
  if (drag) endDrag(id, seat);
  return drag;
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
    Object.values(get(id).drags)
      .flatMap((d) => [...d.hide, ...d.things.map((t) => t.key).filter((k) => k !== 'c')])
      .join('\n'),
  );
  return useMemo(() => new Set(ids ? ids.split('\n') : []), [ids]);
}
