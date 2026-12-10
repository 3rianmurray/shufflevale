// Online tables: one table shared by several phones. The table's split into items (each stack, piece and hand is
// one), and only the items a move changes are sent. Each item has a revision on the server: a move made on an item
// someone else changed first is turned down whole, so a card can never end up in two places.
// Pure logic here (no React, no phone, no network), so it can be tested.

import type { SandboxCard, SandboxStack, SandboxTable, TablePiece } from '../sandbox';

/** A table's shared items, by key: `s:<id>` a stack, `p:<id>` a piece, `h:<n>` a hand, and so on (see toItems). */
export type Items = Record<string, unknown>;

/** The table's own settings that are shared. (The camera, the theme, hiding the hands and the like are each phone's own.) */
const SHARED = ['name', 'handNames', 'snapToGrid', 'showGrid', 'gridStep', 'lockedGroups', 'focus', 'rules', 'turnOf'] as const;

/** Items anyone's change simply replaces: the drawing orders, the settings, and the decks. The rest are checked. */
// (And three that aren't the table's: `by`, the seat that moved last, `turn`, the last turn ended, and `u`, the last
// move undone or made again, and `g`, the last things laid out in a grid.)
const isLoose = (key: string) => ['so', 'po', 'by', 'turn', 'u', 'g'].includes(key) || key.startsWith('m:') || key.startsWith('d:') || key.startsWith('c:');

/** Things laid out in a grid (their keys): by whom, and when, to tell it from the last. Sent with it, as `g`. */
export interface Gridded {
  seat: number;
  at: number;
  keys: string[];
}
export function griddedIn(value: unknown): Gridded | null {
  const g = value as Partial<Gridded> | null | undefined;
  return g && typeof g.seat === 'number' && typeof g.at === 'number' && Array.isArray(g.keys) ? { seat: g.seat, at: g.at, keys: g.keys.filter((k) => typeof k === 'string') } : null;
}

/** A move undone (or made again, `redo`): whose, and when, to tell it from the last. Sent with it, as `u`. */
export interface Undone {
  redo: boolean;
  seat: number;
  at: number;
}
export function undoneIn(value: unknown): Undone | null {
  const u = value as Partial<Undone> | null | undefined;
  return u && typeof u.seat === 'number' && typeof u.at === 'number' ? { redo: u.redo === true, seat: u.seat, at: u.at } : null;
}
/** What's said of it. */
export const undoneText = (name: string, redo: boolean) => `${name} ${redo ? 'redid' : 'undid'} a move`;

/** A value as text, the same whatever order its fields are in (the server doesn't keep it), and without empty ones. */
export function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${canonical(o[k])}`).join(',')}}`;
  }
  return JSON.stringify(v ?? null);
}

const same = (a: unknown, b: unknown) => a === b || canonical(a) === canonical(b);

/** A table as its shared items. */
export function toItems(t: SandboxTable): Items {
  const items: Items = { so: t.stacks.map((s) => s.id) };
  for (const s of t.stacks) items[`s:${s.id}`] = s;
  if (t.pieces?.length) items.po = t.pieces.map((p) => p.id);
  for (const p of t.pieces ?? []) items[`p:${p.id}`] = p;
  t.hands.forEach((h, i) => (items[`h:${i}`] = h));
  if (t.trash?.length) items.t = t.trash;
  for (const k of SHARED) if (t[k] !== undefined) items[`m:${k}`] = t[k];
  return items;
}

/** Things by id, in the order given; any it doesn't list come after, always in the same order on every phone. */
function inOrder<T extends { id: string }>(all: T[], order: unknown): T[] {
  const at = new Map((Array.isArray(order) ? order : []).map((id, i) => [id, i]));
  return [...all].sort((a, b) => {
    const x = at.get(a.id) ?? Infinity;
    const y = at.get(b.id) ?? Infinity;
    return x === y ? (a.id < b.id ? -1 : 1) : x - y;
  });
}

/** A phone's table with the shared items put in: what's each phone's own (its camera, say) is kept from `local`. */
export function fromItems(local: SandboxTable, items: Items): SandboxTable {
  const stacks: SandboxStack[] = [];
  const pieces: TablePiece[] = [];
  for (const [key, value] of Object.entries(items)) {
    if (key.startsWith('s:')) {
      const s = value as SandboxStack;
      if (Array.isArray(s?.cards) && s.cards.length) stacks.push(s);
    } else if (key.startsWith('p:')) pieces.push(value as TablePiece);
  }
  const next: SandboxTable = {
    ...local,
    stacks: inOrder(stacks, items.so),
    pieces: inOrder(pieces, items.po),
    hands: local.hands.map((_, i) => (items[`h:${i}`] as SandboxCard[] | undefined) ?? []),
    trash: (items.t as SandboxCard[] | undefined) ?? [],
  };
  const settings = next as unknown as Record<string, unknown>;
  for (const k of SHARED) {
    const value = items[`m:${k}`];
    // Every table has these two, whatever arrives.
    if (value === undefined && (k === 'name' || k === 'handNames')) continue;
    settings[k] = value;
  }
  return next;
}

/** The items that differ, with what each became (null for gone). */
export function diff(base: Items, next: Items): { key: string; value: unknown }[] {
  const out: { key: string; value: unknown }[] = [];
  for (const key of new Set([...Object.keys(base), ...Object.keys(next)])) {
    if (!same(base[key], next[key])) out.push({ key, value: next[key] ?? null });
  }
  return out;
}

/** A saved picture's path: the same on every phone, so pictures are found by it. Nothing else is read or written. */
const PICTURE = /^decks\/[\w-]+\/[\w-]+\.\w{3,4}$/;
export const isPicturePath = (path: string) => PICTURE.test(path);

/** Every saved picture mentioned anywhere in a value. */
export function picturesIn(value: unknown, into = new Set<string>()): Set<string> {
  if (typeof value === 'string') {
    if (isPicturePath(value)) into.add(value);
  } else if (Array.isArray(value)) for (const v of value) picturesIn(v, into);
  else if (value && typeof value === 'object') for (const v of Object.values(value)) picturesIn(v, into);
  return into;
}

/** A changed item being sent: what it became (null for gone), and the revision it was changed from (none unchecked). */
export interface Change {
  key: string;
  value: unknown;
  base?: number;
}
/** An item as the server has it. */
export interface ServerItem {
  key: string;
  value: unknown;
  rev: number;
  /** Whose change it was (their seat), if it's known. */
  seat?: number | null;
}

/** How a room reaches the server (and, in tests, a pretend one). */
export interface Transport {
  /** Sends changes, all or none: the revision they became, or null if someone else changed one of them first. */
  push(changes: Change[]): Promise<number | null>;
  /** Everything changed after a revision, and the latest revision. */
  pull(since: number): Promise<{ rev: number; items: ServerItem[] }>;
  /** Before changes are sent: their pictures uploaded. */
  beforePush(changes: Change[]): Promise<void>;
  /** Before changes are shown: their pictures downloaded, their decks added. */
  beforeShow(items: ServerItem[]): Promise<void>;
}

export interface RoomEvents {
  /** The table changed, by someone else (or, `turnedDown`, a move of ours was). */
  onRemote(turnedDown?: boolean): void;
  /** Caught up with everyone, and it's been shown. */
  onCaughtUp?(): void;
  /** A move of ours was turned down: someone else moved it first. */
  onConflict(): void;
  /** Whether the server can be reached. */
  onOnline(on: boolean): void;
}

/** Changed from whatever an earlier move of ours, still being sent, makes it. */
const FROM_MINE = -1;

/** One phone's end of a shared table. */
export class RoomSync {
  /** The items as the server last had them, each one's revision, and the revision caught up to. */
  private known: Items = {};
  private revs: Record<string, number> = {};
  private rev = 0;
  /** Our own moves not yet taken by the server, oldest first; while `sending`, the first is on its way. */
  private pending: Change[][] = [];
  private sending = false;
  private pulling = false;
  private pullAgain = false;
  private paused = false;
  private closed = false;
  private transport: Transport;
  private events: RoomEvents;
  private retryMs: number;
  ready = false;

  constructor(transport: Transport, events: RoomEvents, retryMs = 2000) {
    this.transport = transport;
    this.events = events;
    this.retryMs = retryMs;
  }

  /** The revision this phone's caught up to. */
  get revision() {
    return this.rev;
  }

  /** Whether something's being carried here (see pause). */
  get isPaused() {
    return this.paused;
  }

  /** The table's items as they should show: the server's, with our own moves on top. */
  view(): Items {
    const items = { ...this.known };
    for (const batch of this.pending) {
      for (const { key, value } of batch) {
        if (value === null) delete items[key];
        else items[key] = value;
      }
    }
    return items;
  }

  /**
   * A move made here, from the table as it was to as it is. False if it can't be: someone else has changed what it
   * moves since (say, while a menu was open). `stamp` goes with it, if it changes anything.
   */
  edit(base: Items, next: Items, stamp: Items = {}): boolean {
    const changes = diff(base, next);
    if (!changes.length) return true;
    if (!this.ready) return false;
    for (const [key, value] of Object.entries(stamp)) changes.push({ key, value });
    const now = this.view();
    if (changes.some(({ key }) => !isLoose(key) && !same(base[key], now[key]))) return false;
    // Added to a move still waiting to be sent, if there's one (a slider's many little changes go as one).
    const waiting = this.pending.length > (this.sending ? 1 : 0) ? this.pending[this.pending.length - 1] : undefined;
    const batch: Change[] = waiting ?? [];
    for (const { key, value } of changes) {
      const already = batch.find((c) => c.key === key);
      if (already) {
        already.value = value;
        continue;
      }
      const mine = this.pending.some((b) => b !== batch && b.some((c) => c.key === key));
      batch.push({ key, value, ...(isLoose(key) ? {} : { base: mine ? FROM_MINE : (this.revs[key] ?? 0) }) });
    }
    if (!waiting) this.pending.push(batch);
    void this.send();
    return true;
  }

  private async send() {
    if (this.sending || this.closed) return;
    this.sending = true;
    let failed = false;
    while (this.pending.length && !this.closed) {
      const batch = this.pending[0];
      try {
        await this.transport.beforePush(batch);
        const rev = await this.transport.push(batch);
        if (this.closed) break;
        this.events.onOnline(true);
        if (rev === null) {
          // Turned down: it, and whatever was done on top of it, undone.
          this.pending = [];
          this.events.onRemote(true);
          this.events.onConflict();
          void this.pull();
          break;
        }
        for (const { key, value } of batch) {
          // (Already changed again by someone else, and heard of: theirs is the later.)
          if (rev < (this.revs[key] ?? 0)) continue;
          if (value === null) delete this.known[key];
          else this.known[key] = value;
          this.revs[key] = rev;
        }
        this.pending.shift();
        for (const later of this.pending) {
          for (const c of later) {
            if (c.base === FROM_MINE && batch.some((b) => b.key === c.key)) {
              // Unless a move between the two changes it as well: then it's from that one.
              const between = this.pending.slice(0, this.pending.indexOf(later)).some((b) => b.some((x) => x.key === c.key));
              if (!between) c.base = rev;
            }
          }
        }
      } catch (e) {
        console.warn('Online send failed', e);
        failed = true;
        this.events.onOnline(false);
        break;
      }
    }
    this.sending = false;
    if (failed && !this.closed) setTimeout(() => void this.send(), this.retryMs);
    // Something moved as the last was being turned down.
    else if (this.pending.length && !this.closed) void this.send();
  }

  /** Catches up with what others have done. */
  async pull(): Promise<void> {
    if (this.closed) return;
    if (this.paused || this.pulling) {
      this.pullAgain = true;
      return;
    }
    this.pulling = true;
    this.pullAgain = false;
    try {
      const { rev, items } = await this.transport.pull(this.rev);
      const fresh = items.filter((it) => it.rev > (this.revs[it.key] ?? 0));
      if (fresh.length) await this.transport.beforeShow(fresh.filter((it) => it.value !== null));
      if (this.closed) return;
      this.events.onOnline(true);
      if (this.paused) {
        // A card was picked up meanwhile: shown once it's put down.
        this.pullAgain = true;
        return;
      }
      const before = this.view();
      for (const it of fresh) {
        if (it.rev <= (this.revs[it.key] ?? 0)) continue;
        this.revs[it.key] = it.rev;
        if (it.value === null) delete this.known[it.key];
        // The same thing kept as the same object, so it isn't drawn again.
        else this.known[it.key] = same(before[it.key], it.value) ? before[it.key] : it.value;
      }
      this.rev = Math.max(this.rev, rev);
      const first = !this.ready;
      this.ready = true;
      if (first || diff(before, this.view()).length) this.events.onRemote();
      this.events.onCaughtUp?.();
    } catch (e) {
      console.warn('Online update failed', e);
      this.events.onOnline(false);
    } finally {
      this.pulling = false;
      if (this.pullAgain && !this.paused) void this.pull();
    }
  }

  /** Others' moves wait while something's being carried here (so it isn't taken from under the finger). */
  pause(on: boolean) {
    this.paused = on;
    if (!on && this.pullAgain) void this.pull();
  }

  close() {
    this.closed = true;
  }
}
