// What players see of one another as it happens, and that isn't kept: things being dragged, pointing, reactions and
// peeking. Pure logic here, so it can be tested.

import type { SandboxCard, SandboxTable } from '../sandbox.ts';
import type { Changes, End, Spot } from './changes.ts';

/** Something being dragged, and where it's got to: a stack `s:<id>`, a piece `p:<id>`, or cards carried (`c`). */
export interface Dragged extends Spot {
  key: string;
  /** The cards carried, as they're seen (just the top few). */
  cards?: SandboxCard[];
}

export interface Drag {
  things: Dragged[];
  /** All the cards carried: not seen where they were. */
  hide: string[];
}

export type Live =
  | ({ k: 'drag' } & Drag)
  | { k: 'drop' }
  | { k: 'point'; x: number; y: number }
  | { k: 'pointed' }
  /** A reaction, by the player's name or at a point on the table. */
  | { k: 'react'; r: string; x?: number; y?: number }
  /** Looking at a stack's top card, or done. */
  | { k: 'peek'; stack: string | null };

/** The most things (and cards) shown being dragged at once. */
export const MOST_DRAGGED = 60;
const MOST_HIDDEN = 300;

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isId = (v: unknown): v is string => typeof v === 'string' && v.length < 80;

/** What another phone sent, if it makes sense. */
export function readLive(raw: unknown): { seat: number; live: Live } | null {
  const m = raw as Record<string, unknown> | null;
  if (!m || !isNum(m.seat) || m.seat < 0 || m.seat > 3) return null;
  const ok = (live: Live) => ({ seat: m.seat as number, live });
  if (m.k === 'drop' || m.k === 'pointed') return ok({ k: m.k });
  if (m.k === 'point') return isNum(m.x) && isNum(m.y) ? ok({ k: 'point', x: m.x, y: m.y }) : null;
  if (m.k === 'react') return isId(m.r) ? ok({ k: 'react', r: m.r, ...(isNum(m.x) && isNum(m.y) ? { x: m.x, y: m.y } : {}) }) : null;
  if (m.k === 'peek') return m.stack === null || isId(m.stack) ? ok({ k: 'peek', stack: m.stack }) : null;
  if (m.k !== 'drag' || !Array.isArray(m.things) || !Array.isArray(m.hide)) return null;
  const things = (m.things as Dragged[]).slice(0, MOST_DRAGGED).filter(
    (t) => isId(t?.key) && isNum(t.x) && isNum(t.y) && isNum(t.angle) && (t.key !== 'c' || (Array.isArray(t.cards) && t.cards.length > 0 && t.cards.every((c) => isId(c?.iid) && isId(c.deckId) && isId(c.cardId)))),
  );
  return ok({ k: 'drag', things, hide: (m.hide as unknown[]).filter(isId).slice(0, MOST_HIDDEN) });
}

/** What a move changed, starting from where its player was seen to let go rather than from where it was. */
export function fromDrop(changes: Changes, drag: Drag | undefined, before: SandboxTable): Changes {
  if (!drag?.things.length) return changes;
  const at = new Map<string, Spot>();
  for (const { key, x, y, angle } of drag.things) {
    const spot = { x, y, angle };
    at.set(key, spot);
    if (key === 'c') for (const iid of drag.hide) at.set(iid, spot);
    else if (key.startsWith('p:')) at.set(key.slice(2), spot);
    else for (const c of before.stacks.find((s) => `s:${s.id}` === key)?.cards ?? []) at.set(c.iid, spot);
  }
  const start = <T extends End>(from: T, ...ids: (string | undefined)[]): T | Spot => ids.map((i) => (i ? at.get(i) : undefined)).find(Boolean) ?? from;
  return {
    ...changes,
    slides: changes.slides.map((s) => ({ ...s, from: start(s.from, s.cards[s.cards.length - 1], s.key) as Spot })),
    flights: changes.flights.map((f) => ({ ...f, from: start(f.from, f.id) })),
  };
}
