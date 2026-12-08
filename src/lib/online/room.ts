// Online tables on this phone: which tables are online, the one that's open kept in step with the server (see
// sync.ts), and its pictures sent and fetched. The server side is supabase/online.sql.
import { createClient } from '@supabase/supabase-js';
import type { SupabaseClient } from '@supabase/supabase-js';
import { Directory, File, Paths } from 'expo-file-system';
import { useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

import { deckIdsOn } from '../deckFile';
import * as haptics from '../haptics';
import type { SandboxTable } from '../sandbox';
import { createSandbox, sandboxes, updateSandbox } from '../sandboxStore';
import { loadOnline, loadOnlineAuth, saveOnline, saveOnlineAuth } from '../storage';
import type { Deck } from '../types';
import { whatChanged } from './changes';
import type { Changes } from './changes';
import { SUPABASE_KEY, SUPABASE_URL } from './config';
import { diff, fromItems, isPicturePath, picturesIn, RoomSync, toItems } from './sync';
import type { Change, Items, ServerItem } from './sync';

/** A table that's online, kept on the phone: its room, the code others join it with, and which hand is this player's. */
export interface OnlineRecord {
  room: string;
  code: string;
  seat: number;
}

/** How an online table's doing, for showing. */
export interface OnlineState extends OnlineRecord {
  /** `connecting`: not caught up yet, so it can't be played; `offline`: it can, and catches up when it's back. */
  status: 'connecting' | 'online' | 'offline';
  /** Something to say for a moment. */
  notice: string | null;
  /** How many times others have changed it (what can be undone goes each time). */
  remote: number;
  /** What the last of those changed, to show it, and whose it was (their seat). */
  news?: Changes & { seat: number; stamp: number };
  /** The last turn ended: whose (their seat), and when. */
  turn?: Turn;
}

interface Turn {
  seat: number;
  n: number;
}

// ---- The server ----

let client: SupabaseClient | null = null;
function server(): SupabaseClient {
  if (client) return client;
  client = createClient(SUPABASE_URL, SUPABASE_KEY, {
    auth: {
      // Who this phone is to the server (nobody in particular: there's no signing up), kept with the app's files.
      storage: {
        getItem: (key) => loadOnlineAuth()[key] ?? null,
        setItem: (key, value) => saveOnlineAuth({ ...loadOnlineAuth(), [key]: value }),
        removeItem: (key) => {
          const { [key]: _gone, ...rest } = loadOnlineAuth();
          saveOnlineAuth(rest);
        },
      },
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,
    },
  });
  return client;
}

async function signIn() {
  const { data, error } = await server().auth.getSession();
  if (error) throw error;
  if (data.session) return;
  const made = await server().auth.signInAnonymously();
  if (made.error) throw made.error;
}

async function call<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await server().rpc(fn, args);
  if (error) throw error;
  return data as T;
}

// ---- Pictures ----

const BUCKET = 'online';
/** How many pictures go at once, and how many links are asked for at once. */
const AT_ONCE = 5;
const LINKS = 100;

async function each<T>(all: T[], work: (item: T) => Promise<void>) {
  const queue = [...all];
  await Promise.all(
    Array.from({ length: Math.min(AT_ONCE, queue.length) }, async () => {
      for (let item = queue.shift(); item !== undefined; item = queue.shift()) await work(item);
    }),
  );
}

/** Pictures each room already has on the server (as far as this phone knows). */
const uploaded = new Map<string, Set<string>>();
const uploadedIn = (room: string) => {
  if (!uploaded.has(room)) uploaded.set(room, new Set());
  return uploaded.get(room)!;
};

async function upload(room: string, paths: Iterable<string>) {
  const there = uploadedIn(room);
  await each([...paths].filter((p) => !there.has(p)), async (path) => {
    const file = new File(Paths.document, path);
    if (file.exists) {
      const type = /\.png$/i.test(path) ? 'image/png' : /\.webp$/i.test(path) ? 'image/webp' : 'image/jpeg';
      const bytes = file.bytesSync();
      const data = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
      const { error } = await server().storage.from(BUCKET).upload(`${room}/${path}`, data, { contentType: type });
      // Already there is as good.
      if (error && !/exists|duplicate/i.test(error.message)) throw error;
    }
    there.add(path);
  });
}

async function download(room: string, paths: Iterable<string>) {
  const there = uploadedIn(room);
  const wanted = [...paths].filter((p) => {
    there.add(p);
    return isPicturePath(p) && !new File(Paths.document, p).exists;
  });
  for (let i = 0; i < wanted.length; i += LINKS) {
    const some = wanted.slice(i, i + LINKS);
    const { data, error } = await server().storage.from(BUCKET).createSignedUrls(some.map((p) => `${room}/${p}`), 600);
    if (error) throw error;
    await each(some.map((path, k) => ({ path, url: data[k]?.signedUrl })), async ({ path, url }) => {
      // (One that was never sent: its card shows blank.)
      if (!url) return;
      const dest = new File(Paths.document, path);
      const dir = new Directory(dest.parentDirectory);
      if (!dir.exists) dir.create({ intermediates: true });
      // Whole before it's in its place, so one cut short isn't taken for the picture.
      const part = new File(Paths.cache, `online-${path.replace(/\W/g, '-')}`);
      if (part.exists) part.delete();
      await File.downloadFileAsync(url, part);
      if (!dest.exists) part.moveSync(dest);
    });
  }
}

// ---- Decks: a table's decks go with it, so the others have its cards. ----

let decksApi: { decks: Deck[]; addSharedDeck: (deck: Deck) => void } | null = null;
/** The app's decks, as they are now (see OnlineBridge). */
export const setOnlineDecks = (api: typeof decksApi) => {
  decksApi = api;
};

/** The decks a table uses that aren't in its room yet, as items for it (without what's only this phone's). */
function deckItems(t: SandboxTable, there: Items): Items {
  const items: Items = {};
  for (const id of deckIdsOn(t)) {
    const d = there[`d:${id}`] ? undefined : decksApi?.decks.find((x) => x.id === id);
    if (!d) continue;
    items[`d:${id}`] = {
      id: d.id,
      name: d.name,
      cardShape: d.cardShape,
      roundness: d.roundness,
      backImage: d.backImage,
      cards: d.cards.map(({ id: cardId, name, image, copies, back }) => ({ id: cardId, name, image, copies, back })),
      createdAt: d.createdAt,
      updatedAt: d.updatedAt,
    };
  }
  return items;
}

function addDeck(value: unknown) {
  const d = value as Deck;
  const fine =
    typeof d?.id === 'string' && /^[\w-]+$/.test(d.id) && typeof d.name === 'string' && Array.isArray(d.cards) &&
    d.cards.every((c) => typeof c?.id === 'string' && typeof c.image === 'string' && isPicturePath(c.image) && (!c.back || isPicturePath(c.back))) &&
    (!d.backImage || isPicturePath(d.backImage));
  if (fine) decksApi?.addSharedDeck({ ...d, backImage: d.backImage ?? null });
}

// ---- Which tables are online ----

const records = (): Record<string, OnlineRecord> => loadOnline();
const states = new Map<string, OnlineState>();
const listeners = new Set<() => void>();
let checked = false;

function allStates() {
  if (!checked) {
    checked = true;
    for (const [id, r] of Object.entries(records())) states.set(id, { ...r, status: 'connecting', notice: null, remote: 0 });
  }
  return states;
}

function setState(id: string, change: Partial<OnlineState>) {
  const was = allStates().get(id);
  if (!was) return;
  states.set(id, { ...was, ...change });
  listeners.forEach((l) => l());
}

function keepRecord(id: string, record: OnlineRecord) {
  saveOnline({ ...records(), [id]: record });
  const was = allStates().get(id);
  states.set(id, { status: 'connecting', notice: null, remote: 0, ...was, ...record });
  listeners.forEach((l) => l());
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

/** How a table's doing online, or undefined if it isn't an online one. Redraws as it changes. */
export const useOnline = (id: string) => useSyncExternalStore(subscribe, () => allStates().get(id));

const NOTICE_MS = 2500;
const TURN_NOTICE_MS = 5000;
function say(id: string, notice: string, ms = NOTICE_MS) {
  setState(id, { notice });
  setTimeout(() => {
    if (states.get(id)?.notice === notice) setState(id, { notice: null });
  }, ms);
}

/** What a player's called: their hand's name, if it's been given one. */
function playerName(t: SandboxTable, seat: number) {
  const name = t.handNames[seat];
  return !name || /^Hand \d$/.test(name) ? `Player ${seat + 1}` : name;
}

/** Puts a table online: its room made, and everything on it sent. Its code, for others to join with. */
export async function startOnline(table: SandboxTable): Promise<string> {
  await signIn();
  const made = await call<{ id: string; code: string; seat: number }>('online_create');
  const items = { ...toItems(table), ...deckItems(table, {}) };
  await upload(made.id, picturesIn(items));
  await call('online_push', { room_id: made.id, changes: Object.entries(items).map(([key, value]) => ({ key, value })) });
  keepRecord(table.id, { room: made.id, code: made.code, seat: made.seat });
  return made.code;
}

/** Joins an online table by its code: the table here (a new one, or the one already joined). */
export async function joinOnline(code: string): Promise<{ id: string } | 'none' | 'full'> {
  await signIn();
  const got = await call<{ id: string; code: string; seat: number; full?: boolean } | null>('online_join', { room_code: code });
  if (!got) return 'none';
  if (got.full) return 'full';
  const already = Object.entries(records()).find(([id, r]) => r.room === got.id && sandboxes().some((t) => t.id === id));
  const id = already?.[0] ?? createSandbox('Online Table').id;
  keepRecord(id, { room: got.id, code: got.code, seat: got.seat });
  return { id };
}

/** Takes a table offline on this phone: it stays here as it is, no longer shared. The others play on. */
export function leaveOnline(id: string) {
  const { [id]: _gone, ...rest } = records();
  saveOnline(rest);
  allStates().delete(id);
  listeners.forEach((l) => l());
}

// ---- The online table that's open ----

const open = new Map<string, RoomSync>();

/** Asked anyway this often, in case news of a change was missed. */
const CHECK_MS = 5000;
/** After failing to connect, tried again this much later. */
const RETRY_MS = 3000;

/** Keeps an online table in step while it's open. Returns what stops it. */
export function openOnline(id: string): () => void {
  let stopped = false;
  const stops: (() => void)[] = [];
  const stop = () => {
    stopped = true;
    stops.splice(0).forEach((fn) => fn());
  };

  const connect = async () => {
    const record = records()[id];
    if (!record || stopped) return;
    try {
      await signIn();
      // Joined afresh each time: the same seat if it's still this player's.
      const got = await call<{ id: string; code: string; seat: number; full?: boolean } | null>('online_join', { room_code: record.code });
      if (stopped) return;
      if (!got || got.full) {
        setState(id, { status: 'connecting', notice: got ? 'This table is full' : 'This table is no longer online' });
        return;
      }
      keepRecord(id, { room: got.id, code: got.code, seat: got.seat });
      follow(got.id);
    } catch (e) {
      console.warn('Could not connect', e);
      if (!stopped) setTimeout(() => void connect(), RETRY_MS);
    }
  };

  const follow = (room: string) => {
    const sync: RoomSync = new RoomSync(
      {
        push: (changes: Change[]) => call<number | null>('online_push', { room_id: room, changes }),
        pull: (since: number) => call<{ rev: number; items: ServerItem[] }>('online_pull', { room_id: room, since }),
        beforePush: (changes) => upload(room, picturesIn(changes)),
        beforeShow: async (items) => {
          await download(room, picturesIn(items));
          for (const it of items) if (it.key.startsWith('d:')) addDeck(it.value);
        },
      },
      {
        onRemote: (turnedDown) => {
          const t = sandboxes().find((x) => x.id === id);
          const was = states.get(id);
          if (!t || !was) return;
          const items = sync.view();
          const next = fromItems(t, items);
          const turn = items.turn as Turn | undefined;
          if (turn && turn.seat !== was.seat && turn.n !== was.turn?.n) {
            haptics.success();
            say(id, `${playerName(next, turn.seat)} ended their turn`, TURN_NOTICE_MS);
          }
          if (turn?.n !== was.turn?.n) setState(id, { turn });
          if (!turnedDown && !diff(toItems(t), toItems(next)).length) return;
          // Nothing's news on a table only just joined.
          const empty = !t.stacks.length && !t.pieces?.length && t.hands.every((h) => !h.length);
          const changes = turnedDown || empty ? null : whatChanged(t, next);
          const by = items.by;
          // (Whose it was isn't known for something of ours: someone else's, then.)
          const seat = typeof by === 'number' && by !== was.seat ? by : was.seat === 0 ? 1 : 0;
          // What to show first, then the table: it can reach the screen a moment before what's set after it.
          setState(id, { remote: was.remote + 1, ...(changes?.changed.length ? { news: { ...changes, seat, stamp: Date.now() } } : {}) });
          updateSandbox(next);
        },
        onConflict: () => {
          haptics.warn();
          say(id, 'Someone else moved that first');
        },
        onOnline: (on) => {
          const status = !sync.ready && !on ? 'connecting' : on ? 'online' : 'offline';
          if (states.get(id)?.status !== status) setState(id, { status });
        },
      },
    );
    open.set(id, sync);
    const channel = server()
      .channel(`online:${room}`, { config: { private: true } })
      .on('broadcast', { event: 'changed' }, () => void sync.pull())
      .subscribe((s) => {
        if (s === 'SUBSCRIBED') void sync.pull();
      });
    const timer = setInterval(() => void sync.pull(), CHECK_MS);
    const back = AppState.addEventListener('change', (s) => {
      if (s !== 'active') return void server().auth.stopAutoRefresh();
      void server().auth.startAutoRefresh();
      void sync.pull();
    });
    stops.push(() => {
      sync.close();
      if (open.get(id) === sync) open.delete(id);
      clearInterval(timer);
      back.remove();
      void server().removeChannel(channel);
      setState(id, { status: 'connecting' });
    });
    void sync.pull();
  };

  void connect();
  return stop;
}

/** Saves a move made on an online table (from the table as it was, to as it is), and sends it. */
export function editOnline(base: SandboxTable, next: SandboxTable) {
  const sync = open.get(next.id);
  const view = sync?.view() ?? {};
  const decks = Object.fromEntries(Object.entries(view).filter(([k]) => k.startsWith('d:')));
  const ok = !!sync && sync.edit({ ...toItems(base), ...decks }, { ...toItems(next), ...decks, ...deckItems(next, view) }, { by: records()[next.id]?.seat ?? 0 });
  if (ok) return updateSandbox(fromItems(next, sync.view()));
  haptics.warn();
  say(next.id, sync?.ready ? 'Someone else moved that first' : 'Still connecting');
  // Where this phone's looking is its own, all the same.
  const now = sandboxes().find((t) => t.id === next.id);
  if (now) updateSandbox({ ...now, camera: next.camera });
}

/** Tells the others this player's turn is over. */
export function endTurn(id: string) {
  const seat = states.get(id)?.seat;
  if (seat === undefined) return;
  const turn: Turn = { seat, n: Date.now() };
  if (!open.get(id)?.edit({}, { turn })) return say(id, 'Still connecting');
  haptics.tick();
  setState(id, { turn });
}

/** Others' moves wait while something's being carried on this phone. */
export const pauseOnline = (id: string, on: boolean) => open.get(id)?.pause(on);
