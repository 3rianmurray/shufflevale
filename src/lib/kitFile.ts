// Kits in a Shufflevale file (see deckFile.ts): packed with their dice faces as the file's pictures, read back
// with everything checked (anyone can send a file), and pointed at the decks as they're added.
import { KIT_DIE_SIDES, MAX_COUNTERS, MAX_KIT_DICE, MAX_PLAYERS } from './kit.ts';
import type { KitDie, KitTool, Session } from './types';

/** A kit to go in a file: with the table theme chosen for it, if one was. */
export type SavedKit = Session & { theme?: string };

/**
 * A kit in a file: its decks by their ids in the file, its tools as they are (dice faces as keys into the file's
 * pictures), and its pages' order, by those decks' and tools' ids.
 */
export interface FileKit {
  /** The kit it is, where it was first made (see `Session.origin`). */
  origin?: string;
  name: string;
  decks: string[];
  tools?: KitTool[];
  order?: string[];
  theme?: string;
}

/** A kit packed for a file; `keyOf` puts a saved picture (by its path) in the file and gives its key. */
export function packKit(kit: SavedKit, keyOf: (path: string) => string): FileKit {
  const tools = kit.tools?.map((t): KitTool => {
    // A countdown under way is left behind: it opens set to its time, not started.
    if (t.kind === 'timer') return { id: t.id, kind: t.kind, seconds: t.seconds };
    if (t.kind !== 'dice') return t;
    return {
      ...t,
      // (Which dice are picked out is of the moment.)
      dice: t.dice.map(({ selected: _picked, faces, ...d }) => ({ ...d, ...(faces ? { faces: faces.map((f) => (f ? keyOf(f) : null)) } : {}) })),
    };
  });
  return {
    origin: kit.origin ?? kit.id,
    name: kit.name,
    decks: kit.deckIds,
    ...(tools?.length ? { tools } : {}),
    ...(kit.order ? { order: kit.order } : {}),
    ...(kit.theme ? { theme: kit.theme } : {}),
  };
}

// What a kit in a file may hold.
const MAX_NAME = 60;
const MAX_KIT_DECKS = 50;
const MAX_TOOLS = 30;
const MAX_ROUNDS = 500;
const MAX_VALUE = 1_000_000;
/** The longest a timer can be set for (as `setTimer`). */
const MAX_SECONDS = 999 * 60;

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const id = (v: unknown) => (typeof v === 'string' && v.length > 0 && v.length <= 64 ? v : undefined);
const name = (v: unknown, fallback: string) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, MAX_NAME).trim() : fallback);
const color = (v: unknown) => (typeof v === 'string' && /^#[0-9a-f]{3,8}$/i.test(v) ? v : undefined);
const whole = (v: unknown, min: number, max: number, fallback: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : fallback;
/** A place on the page, as a share of it. */
const share = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : undefined);

function dieFrom(v: unknown, at: string, picture: (key: string) => string | undefined): KitDie[] {
  if (!isObject(v) || !KIT_DIE_SIDES.includes(v.sides as number)) return [];
  const sides = v.sides as number;
  const die: KitDie = { id: at, sides, value: whole(v.value, 1, sides, sides), angle: whole(v.angle, -360, 360, 0) };
  const own = color(v.color);
  if (own) die.color = own;
  const x = share(v.x);
  const y = share(v.y);
  if (x !== undefined && y !== undefined) Object.assign(die, { x, y });
  // Only a six-sided die takes faces of the player's own.
  if (sides === 6 && Array.isArray(v.faces)) {
    const given: unknown[] = v.faces;
    const faces = Array.from({ length: 6 }, (_, i) => {
      const key = given[i];
      return typeof key === 'string' ? (picture(key) ?? null) : null;
    });
    if (faces.some(Boolean)) {
      die.faces = faces;
      const tints = list(v.faceColors);
      const faceColors = faces.map((f, i) => (f ? (color(tints[i]) ?? null) : null));
      if (faceColors.some(Boolean)) die.faceColors = faceColors;
    }
  }
  return [die];
}

function toolFrom(v: unknown, at: string, picture: (key: string) => string | undefined): KitTool[] {
  if (!isObject(v)) return [];
  switch (v.kind) {
    case 'dice': {
      const dice = list(v.dice)
        .slice(0, MAX_KIT_DICE)
        .flatMap((d, i) => dieFrom(d, `${at}-${i}`, picture));
      return [{ id: at, kind: 'dice', dice, ...(v.grid === true ? { grid: true } : {}) }];
    }
    case 'coin':
      return [{ id: at, kind: 'coin', value: v.value === 2 ? 2 : 1 }];
    case 'counters': {
      const counters = list(v.counters)
        .slice(0, MAX_COUNTERS)
        .flatMap((c, i) =>
          isObject(c) ? [{ id: `${at}-${i}`, name: name(c.name, `Counter ${i + 1}`), value: whole(c.value, -MAX_VALUE, MAX_VALUE, 0) }] : [],
        );
      return [{ id: at, kind: 'counters', counters }];
    }
    case 'score': {
      const given = list(v.players).slice(0, MAX_PLAYERS);
      const players = given.length ? given.map((p, i) => name(p, `Player ${i + 1}`)) : ['Player 1', 'Player 2'];
      const rounds = list(v.rounds)
        .slice(0, MAX_ROUNDS)
        .map((r) => players.map((_, p) => whole(list(r)[p], -MAX_VALUE, MAX_VALUE, 0)));
      return [{ id: at, kind: 'score', players, rounds: rounds.length ? rounds : [players.map(() => 0)] }];
    }
    case 'timer':
      return [{ id: at, kind: 'timer', seconds: whole(v.seconds, 1, MAX_SECONDS, 60) }];
    default:
      return [];
  }
}

/**
 * A kit from a file, checked, or null. `decks` are the file's own decks' ids (the only ones it can have), and
 * `picture` keeps one of its pictures if it's sound, giving its key back.
 */
export function kitFrom(v: unknown, decks: ReadonlySet<string>, picture: (key: string) => string | undefined): FileKit | null {
  if (!isObject(v)) return null;
  const inKit = [...new Set(list(v.decks).filter((d): d is string => typeof d === 'string' && decks.has(d)))].slice(0, MAX_KIT_DECKS);
  const taken = new Set(inKit);
  const tools: KitTool[] = [];
  for (const t of list(v.tools).slice(0, MAX_TOOLS)) {
    // Its id from the file, which the order goes by (one without, or sharing one, is given its own).
    let at = isObject(t) ? id(t.id) : undefined;
    for (let n = tools.length; !at || taken.has(at); n++) at = `tool${n}`;
    const [tool] = toolFrom(t, at, picture);
    if (!tool) continue;
    taken.add(at);
    tools.push(tool);
  }
  const order = [...new Set(list(v.order).filter((p): p is string => typeof p === 'string' && taken.has(p)))];
  const origin = id(v.origin);
  return {
    ...(origin ? { origin } : {}),
    name: name(v.name, 'Imported kit'),
    decks: inKit,
    ...(tools.length ? { tools } : {}),
    ...(order.length ? { order } : {}),
    ...(typeof v.theme === 'string' && v.theme.length <= 20 ? { theme: v.theme } : {}),
  };
}

/**
 * A file's kit as it's to be kept: pointed at its decks as they were added (`decks`: their ids, by their ids in the
 * file), its tools given fresh ids from `ids`, and its dice's pictures saved through `picture`.
 */
export function remapKit(
  kit: FileKit,
  decks: ReadonlyMap<string, string>,
  ids: () => string,
  picture: (key: string) => string | undefined,
): Pick<Session, 'name' | 'deckIds' | 'tools' | 'order' | 'origin'> {
  const moved = new Map<string, string>();
  const deckIds = kit.decks.flatMap((d) => {
    const to = decks.get(d);
    if (!to) return [];
    moved.set(d, to);
    return [to];
  });
  const fresh = (was: string) => {
    const next = ids();
    moved.set(was, next);
    return next;
  };
  const tools = kit.tools?.map((t): KitTool => {
    const own = fresh(t.id);
    if (t.kind === 'counters') return { ...t, id: own, counters: t.counters.map((c) => ({ ...c, id: ids() })) };
    if (t.kind !== 'dice') return { ...t, id: own };
    return {
      ...t,
      id: own,
      dice: t.dice.map(({ faces, faceColors, ...d }) => {
        const art = faces?.map((f) => (f ? (picture(f) ?? null) : null));
        return { ...d, id: ids(), ...(art?.some(Boolean) ? { faces: art, ...(faceColors ? { faceColors } : {}) } : {}) };
      }),
    };
  });
  const order = kit.order?.flatMap((p) => moved.get(p) ?? []);
  return {
    name: kit.name,
    deckIds: [...new Set(deckIds)],
    ...(tools?.length ? { tools } : { tools: undefined }),
    order: order?.length ? order : undefined,
    origin: kit.origin,
  };
}
