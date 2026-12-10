// Online tables on this phone: which tables are online, the one that's open kept in step with the server (see
// sync.ts), and its pictures sent and fetched. The server side is supabase/online.sql.
import { createClient } from '@supabase/supabase-js';
import type { RealtimeChannel, SupabaseClient } from '@supabase/supabase-js';
import { Directory, File, Paths } from 'expo-file-system';
import { useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

import { deckIdsOn } from '../deckFile';
import * as haptics from '../haptics';
import { newId } from '../id';
import type { SandboxTable } from '../sandbox';
import { createSandbox, deleteSandbox, sandboxes, updateSandbox } from '../sandboxStore';
import { loadOnline, loadOnlineAuth, loadPrevious, loadSettings, saveOnline as writeOnline, saveOnlineAuth, saveSettings } from '../storage';
import type { SavedOnline } from '../storage';
import type { Deck } from '../types';
import { whatChanged } from './changes';
import { chatChange, chatIn } from './chat';
import type { ChatMessage } from './chat';
import type { Changes } from './changes';
import { SUPABASE_KEY, SUPABASE_URL } from './config';
import { addGuestDeck, dropGuestDecks, dropPictures, guestDecksBut, picturesCame } from './guests';
import { fromDrop, readLive } from './live';
import type { Live } from './live';
import { clearLive, holdLive, showLive, takeDrags } from './liveStore';
import { replayOf, timelineOf } from './replay';
import type { Move, Replay } from './replay';
import { inTurnOrder, turnAmong, withRules } from './rules';
import type { OnlineRules } from './rules';
import { diff, fromItems, griddedIn, isPicturePath, picturesIn, RoomSync, toItems, undoneIn, undoneText } from './sync';
import type { Change, Items, ServerItem } from './sync';

/** A table that's online, kept on the phone: its room, the code others join it with, and which hand is this player's. */
export type OnlineRecord = SavedOnline;

/** How an online table's doing, for showing. */
export interface OnlineState extends OnlineRecord {
  /** The chat’s messages (not known till it’s connected). */
  chat?: ChatMessage[];
  /** The last message to come from someone else while the table's been open. */
  heard?: ChatMessage;
  /** `connecting`: not caught up yet, so it can't be played; `offline`: it can, and catches up when it's back. */
  status: 'connecting' | 'online' | 'offline';
  /** Something to say for a moment. */
  notice: string | null;
  /** How many times others have changed it (what can be undone goes each time). */
  remote: number;
  /** What the last of those changed, to show it, and whose it was (their seat). */
  /** (`by`: the seat of whoever changed each thing, where it's known.) */
  /** (`gridded`: the things just laid out in a grid, marked together.) */
  news?: Changes & { seat: number; by: Record<string, number>; stamp: number; gridded?: string[] };
  /** The seats of the players who've the table open now (not known till it's connected). */
  here?: number[];
  /** This player's just ended their turn, and no one's done anything since: they can take it back. */
  endedTurn?: boolean;
  /** Others' moves to play back, one by one (new each time there's one to play). */
  replay?: Replay;
  /** Why it can't be played any more, if it can't. */
  closed?: string;
}

// ---- The server ----

/** An answer that hasn't come by now isn't coming (a connection can die without a word, say while the app's away): it's asked again. */
const ANSWER_MS = 15000;
/** A picture's given longer, as is sending a whole table. */
const PICTURE_MS = 60000;

/** Fails if something isn't done in time. */
function inTime<T>(work: PromiseLike<T>, ms = ANSWER_MS): Promise<T> {
  return new Promise((done, fail) => {
    const timer = setTimeout(() => fail(new Error('No answer')), ms);
    work.then(done, fail).then(() => clearTimeout(timer));
  });
}

/** Asks the server, giving up in time. (Given up here too, or the next thing asked may wait for it: signing in does.) */
async function ask(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const given = init?.signal;
  const stop = new AbortController();
  const giveUp = () => stop.abort();
  if (given?.aborted) giveUp();
  given?.addEventListener('abort', giveUp);
  const url = typeof input === 'string' ? input : String((input as Request).url ?? input);
  const ms = /\/storage\/|online_push/.test(url) ? PICTURE_MS : ANSWER_MS;
  const timer = setTimeout(giveUp, ms);
  try {
    return await inTime(fetch(input, { ...init, signal: stop.signal }), ms + 500);
  } finally {
    clearTimeout(timer);
    given?.removeEventListener('abort', giveUp);
  }
}

let client: SupabaseClient | null = null;
function server(): SupabaseClient {
  if (client) return client;
  client = createClient(SUPABASE_URL, SUPABASE_KEY, {
    global: { fetch: ask },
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
  const { data, error } = await inTime(server().auth.getSession());
  if (error) throw error;
  if (data.session) return;
  const made = await inTime(server().auth.signInAnonymously());
  if (made.error) throw made.error;
}

async function call<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await inTime(server().rpc(fn, args), PICTURE_MS);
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

/** Downloads the pictures that aren't here; `came` is told those that do, a few at a time. */
async function download(room: string, paths: Iterable<string>, came: (paths: string[]) => void) {
  const there = uploadedIn(room);
  const wanted = [...paths].filter((p) => {
    there.add(p);
    return isPicturePath(p) && !new File(Paths.document, p).exists;
  });
  for (let i = 0; i < wanted.length; i += LINKS) {
    const some = wanted.slice(i, i + LINKS);
    const { data, error } = await server().storage.from(BUCKET).createSignedUrls(some.map((p) => `${room}/${p}`), 600);
    if (error) throw error;
    let got: string[] = [];
    const tell = () => {
      came(got);
      got = [];
    };
    await each(some.map((path, k) => ({ path, url: data[k]?.signedUrl })), async ({ path, url }) => {
      // (One that was never sent: its card shows blank.)
      if (!url) return;
      const dest = new File(Paths.document, path);
      const dir = new Directory(dest.parentDirectory);
      if (!dir.exists) dir.create({ intermediates: true });
      // Whole before it's in its place, so one cut short isn't taken for the picture.
      const part = new File(Paths.cache, `online-${path.replace(/\W/g, '-')}`);
      if (part.exists) part.delete();
      await inTime(File.downloadFileAsync(url, part), PICTURE_MS);
      if (!dest.exists) part.moveSync(dest);
      got.push(path);
      if (got.length >= 10) tell();
    }).finally(tell);
  }
}

// ---- Decks: a table's decks go with it, so the others have its cards. ----

let decksApi: { decks: Deck[] } | null = null;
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

function addDeck(id: string, value: unknown) {
  const d = value as Deck;
  const fine =
    typeof d?.id === 'string' && /^[\w-]+$/.test(d.id) && typeof d.name === 'string' && Array.isArray(d.cards) &&
    d.cards.every((c) => typeof c?.id === 'string' && typeof c.image === 'string' && isPicturePath(c.image) && (!c.back || isPicturePath(c.back))) &&
    (!d.backImage || isPicturePath(d.backImage));
  // (One of this player's own is drawn from their own.)
  if (fine && !decksApi?.decks.some((x) => x.id === d.id)) addGuestDeck(id, { ...d, backImage: d.backImage ?? null });
}

// ---- Which tables are online ----

// (Read once: a read gone wrong later would have the rest forgotten with the next save.)
let kept: Record<string, OnlineRecord> | null = null;
const records = (): Record<string, OnlineRecord> => (kept ??= loadOnline());
function saveOnline(next: Record<string, OnlineRecord>) {
  kept = next;
  writeOnline(next);
}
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

function keepRecord(id: string, change: OnlineRecord) {
  const record = { ...records()[id], ...change };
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

/** Whether a table's someone else's, joined online: it isn't copied, shared or backed up. */
export const isGuestTable = (id: string) => records()[id] !== undefined && !isHost(id);
export const isOnlineTable = (id: string) => records()[id] !== undefined;
/** (One from before this was kept: its maker has the first seat.) */
const isHost = (id: string) => records()[id]?.host ?? records()[id]?.seat === 0;

/** How a table's doing online, or undefined if it isn't an online one. Redraws as it changes. */
export const useOnline = (id: string) => useSyncExternalStore(subscribe, () => allStates().get(id));

const NOTICE_MS = 2500;
const TURN_NOTICE_MS = 5000;
/** Something to say over an online table, for a moment. */
export function say(id: string, notice: string, ms = NOTICE_MS) {
  setState(id, { notice });
  setTimeout(() => {
    if (states.get(id)?.notice === notice) setState(id, { notice: null });
  }, ms);
}

// ---- Who's playing: each player has one name, for every table, which their hand takes ----

const NAME_MAX = 20;
let myName: string | null = null;
/** What this player's called, or '' if they haven't said. */
export const username = () => (myName ??= loadSettings().username ?? '');
export function setUsername(name: string) {
  myName = name.trim().slice(0, NAME_MAX).trim();
  saveSettings({ ...loadSettings(), username: myName });
  for (const id of open.keys()) sendName(id);
}

const isUnnamed = (handName: string | undefined) => !handName || /^Hand \d$/.test(handName);

/** This player's hand takes their name, unless it has already (the host may have called it something else since). */
function sendName(id: string) {
  const record = records()[id];
  const t = sandboxes().find((x) => x.id === id);
  if (!username() || !record || !t || !open.get(id)?.ready) return;
  const named = `${record.seat}:${username()}`;
  if (record.named === named && !isUnnamed(t.handNames[record.seat])) return;
  if (t.handNames[record.seat] !== username()) editOnline(t, { ...t, handNames: t.handNames.map((n, i) => (i === record.seat ? username() : n)) });
  saveOnline({ ...records(), [id]: { ...records()[id], named } });
}

/** Finds out which seats are taken. */
async function findSeats(id: string) {
  try {
    const seats = await seatsTaken(id);
    const record = records()[id];
    if (!record || (record.seats ?? []).join() === seats.join()) return;
    saveOnline({ ...records(), [id]: { ...record, seats } });
    setState(id, { seats });
  } catch (e) {
    console.warn('Could not get players', e);
  }
}

/** The players at an online table, by seat: this player, and the others there. */
export const playersAt = (online: OnlineRecord) => [0, 1, 2, 3].filter((s) => s === online.seat || online.seats?.includes(s));

/** What a player's called: their hand's name, if it's been given one. */
export function playerName(t: SandboxTable, seat: number) {
  const name = t.handNames[seat];
  return isUnnamed(name) ? `Player ${seat + 1}` : name;
}

/** Puts a table online: its room made, and everything on it sent. Its code, for others to join with. */
export async function startOnline(table: SandboxTable): Promise<string> {
  await signIn();
  const made = await call<{ id: string; code: string; seat: number }>('online_create');
  // (Its rules from another time online, but not those about who was playing then.)
  const fresh = table.rules ? { ...table, rules: withRules(table.rules, { hosts: [], closed: false, order: [] }) } : table;
  const items = { ...toItems(fresh), ...deckItems(table, {}) };
  await upload(made.id, picturesIn(items));
  await call('online_push', { room_id: made.id, changes: Object.entries(items).map(([key, value]) => ({ key, value })) });
  keepRecord(table.id, { room: made.id, code: made.code, seat: made.seat, host: true, openedAt: Date.now() });
  return made.code;
}

/** Joins an online table by its code: the table here (a new one, or the one already joined). */
export async function joinOnline(code: string): Promise<{ id: string } | 'none' | 'full' | 'removed' | 'closed'> {
  await signIn();
  const got = await call<Joined | null>('online_join', { room_code: code });
  if (!got) return 'none';
  if (got.full) return 'full';
  if (got.removed) return 'removed';
  if (got.closed) return 'closed';
  const already = Object.entries(records()).find(([id, r]) => r.room === got.id && sandboxes().some((t) => t.id === id));
  const id = already?.[0] ?? createSandbox('Online Table').id;
  keepRecord(id, { room: got.id, code: got.code, seat: got.seat, host: got.host, openedAt: Date.now() });
  return { id };
}

interface Joined {
  id: string;
  code: string;
  seat: number;
  host: boolean;
  full?: boolean;
  removed?: boolean;
  closed?: boolean;
}

/** Every picture used by anything but one online table's downloads: they're not deleted with it. */
function usedBut(id: string): Set<string> {
  const used = new Set<string>();
  for (const it of [decksApi?.decks, loadPrevious(), loadSettings(), sandboxes().filter((t) => t.id !== id), guestDecksBut(id).map(([, e]) => e.decks)]) picturesIn(it, used);
  return used;
}

/** A table's no longer online on this phone: other players' decks go from it. */
function forget(id: string) {
  const { [id]: _gone, ...rest } = records();
  saveOnline(rest);
  allStates().delete(id);
  // (Only once this player's own decks are known: theirs stay.)
  if (decksApi) dropGuestDecks(id, usedBut);
  listeners.forEach((l) => l());
}

/** A guest leaves a table: it goes from this phone, with everything downloaded for it. The others play on. */
export async function leaveOnline(id: string) {
  const room = records()[id]?.room;
  forget(id);
  deleteSandbox(id);
  try {
    if (!room) return;
    await signIn();
    await call('online_leave', { room_id: room });
  } catch (e) {
    console.warn('Could not say it was left', e);
  }
}

/** The host ends a table, for everyone: it's deleted from the server. It stays on this phone, as a table of their own. */
export async function endOnline(id: string) {
  const room = records()[id]?.room;
  if (!room) return;
  await signIn();
  try {
    const { items } = await call<{ items: ServerItem[] }>('online_pull', { room_id: room, since: 0 });
    const pictures = [...picturesIn(items)].map((p) => `${room}/${p}`);
    for (let i = 0; i < pictures.length; i += LINKS) {
      const { error } = await server().storage.from(BUCKET).remove(pictures.slice(i, i + LINKS));
      if (error) throw error;
    }
    await call('online_end', { room_id: room });
  } catch (e) {
    if (!isGone(e)) throw e;
  }
  uploaded.delete(room);
  forget(id);
}

/** It's closed already (see OnlineState.closed): off this phone, if it's a guest's. */
export function putAway(id: string) {
  if (isGuestTable(id)) return void leaveOnline(id);
  forget(id);
}

/** Whether the server's answer means this player isn't in the room (any more). */
const isGone = (e: unknown) => /not in this room|not the host/.test((e as { message?: string } | null)?.message ?? '');

/** The seats taken at a table. */
export const seatsTaken = (id: string) => call<number[]>('online_seats', { room_id: records()[id]?.room });
/** The host removes a player. */
export async function removePlayer(id: string, seat: number) {
  await call('online_remove', { room_id: records()[id]?.room, gone_seat: seat });
  void findSeats(id);
  // Whoever has their seat next isn't let do what they were.
  const hosts = sandboxes().find((t) => t.id === id)?.rules?.hosts;
  if (hosts?.includes(seat)) changeRules(id, { hosts: hosts.filter((s) => s !== seat) });
}
/** Closes a table to new players, or opens it again. */
export const closeToNew = (id: string, shut: boolean) => call('online_close', { room_id: records()[id]?.room, shut });

/** Not opened for this long, a table's downloaded pictures are deleted, to save room (opened again, they come again). */
const CLEAR_MS = 30 * 24 * 60 * 60 * 1000;

/** As the app opens: tables since deleted are let go of, and pictures not used for a long while are deleted. */
export function tidyOnline() {
  const tables = new Set(sandboxes().map((t) => t.id));
  for (const [id, r] of Object.entries(records())) {
    // (No tables at all: more likely they couldn't be read.)
    if (!tables.has(id)) {
      if (tables.size) forget(id);
    } else if (r.openedAt && Date.now() - r.openedAt > CLEAR_MS) dropPictures(id, usedBut);
  }
}

/** Fetches pictures a table needs, if it's online. */
export async function fetchPictures(id: string, paths: string[]) {
  const room = records()[id]?.room;
  if (!room) return;
  await signIn();
  await download(room, paths, (came) => picturesCame(id, came));
}

// ---- The online table that's open ----

const open = new Map<string, RoomSync>();

/** Asked anyway this often, in case news of a change was missed. */
const CHECK_MS = 5000;
/** Who's playing is asked no more often than this. */
const SEATS_MS = 4000;
/** After failing to connect, tried again this much later. */
const RETRY_MS = 3000;
/** A table's only taken to have ended once the server's said so this many times: an answer lost on the way looks the same. */
const ENDED_TIMES = 3;
/** Out of the app this long, others' moves since are played back on returning. */
const AWAY_MS = 5000;
/** Till then nothing can be done, but for no longer than this. */
const RETURN_MS = 6000;

/** Keeps an online table in step while it's open. Returns what stops it. */
export function openOnline(id: string): () => void {
  let stopped = false;
  /** The player's just come to it (or back to the app): what's happened since is played back. */
  let returning = true;
  const stops: (() => void)[] = [];
  const stop = () => {
    stopped = true;
    stops.splice(0).forEach((fn) => fn());
  };

  let endedTimes = 0;
  const connect = async () => {
    if (stopped) return;
    const record = records()[id];
    if (!record) return;
    try {
      await signIn();
      // Joined afresh each time: the same seat if it's still this player's.
      const got = await call<Joined | null>('online_join', { room_code: record.code });
      if (stopped) return;
      endedTimes = got ? 0 : endedTimes + 1;
      if (!got && endedTimes < ENDED_TIMES) {
        setTimeout(() => void connect(), RETRY_MS);
        return;
      }
      if (!got || got.full || got.removed || got.closed) {
        setState(id, { status: 'connecting', closed: !got ? 'This table has ended' : got.full ? 'This table is full' : got.closed ? 'This table isn’t taking new players' : 'You were removed from this table' });
        return;
      }
      keepRecord(id, { room: got.id, code: got.code, seat: got.seat, host: got.host, openedAt: Date.now() });
      setState(id, { closed: undefined });
      follow(got.id);
    } catch (e) {
      console.warn('Could not connect', e);
      if (!stopped) setTimeout(() => void connect(), RETRY_MS);
    }
  };

  const follow = (room: string) => {
    /** Moves made since this was last seen, to play back as they're shown. */
    let missed: Move[] = [];
    /** The revision this had caught up to before the latest news; and who last changed each thing. */
    let before: number | undefined;
    /** When the last undo heard of was made (null till the table's first been seen). */
    let undoHeard: number | null = null;
    let gridHeard: number | null = null;
    const changedBy = new Map<string, number>();
    /** Not in the room any more: it was ended, or they were removed. */
    const gone = () => {
      stops.splice(0).forEach((fn) => fn());
      void connect();
    };
    const keepPlace = () => {
      const record = records()[id];
      if (record?.room === room && sync.ready && record.rev !== sync.revision) saveOnline({ ...records(), [id]: { ...record, rev: sync.revision } });
    };
    const sync: RoomSync = new RoomSync(
      {
        push: (changes: Change[]) => call<number | null>('online_push', { room_id: room, changes }),
        pull: async (since: number) => {
          try {
            const seen = sync.ready ? sync.revision : records()[id]?.rev;
            before = seen;
            if (returning && seen !== undefined) missed = await call<Move[]>('online_history', { room_id: room, since: seen });
            const got = await call<{ rev: number; items: ServerItem[] }>('online_pull', { room_id: room, since });
            // (Just those that are in what's been got.)
            missed = missed.filter((m) => m.rev <= got.rev);
            for (const it of got.items) if (typeof it.seat === 'number') changedBy.set(it.key, it.seat);
            return got;
          } catch (e) {
            if (isGone(e) && !stopped) gone();
            throw e;
          }
        },
        beforePush: (changes) => upload(room, picturesIn(changes)),
        beforeShow: async (items) => {
          // Decks' pictures come as they're needed (see picturesNeeded); they're all on the server already.
          const decks = items.filter((it) => it.key.startsWith('d:'));
          for (const p of picturesIn(decks)) uploadedIn(room).add(p);
          await download(room, picturesIn(items.filter((it) => !decks.includes(it))), (came) => picturesCame(id, came));
          for (const it of decks) addDeck(id, it.value);
        },
      },
      {
        onRemote: (turnedDown) => {
          const t = sandboxes().find((x) => x.id === id);
          const was = states.get(id);
          if (!t || !was) return;
          const items = sync.view();
          const next = fromItems(t, items);
          // The chat's no part of the table, so it's kept up by itself.
          const chat = chatIn(items);
          const said = chat[chat.length - 1];
          if (said?.key !== was.chat?.[was.chat.length - 1]?.key || chat.length !== was.chat?.length) {
            // (Someone else's, just said, pops up by the chat button; not what was there already, on opening the table.)
            const heard = was.chat && said && said.seat !== was.seat && !was.chat.some((m) => m.key === said.key) ? said : undefined;
            setState(id, { chat, ...(heard ? { heard } : {}) });
            if (heard) haptics.tick();
          }
          const undone = undoneIn(items.u);
          const newUndo = undone && undoHeard !== null && undone.at !== undoHeard && undone.seat !== was.seat ? undone : null;
          undoHeard = undone?.at ?? 0;
          const gridded = griddedIn(items.g);
          const newGrid = gridded && gridHeard !== null && gridded.at !== gridHeard && gridded.seat !== was.seat ? gridded.keys : undefined;
          gridHeard = gridded?.at ?? 0;
          if (whoseTurn(was, next) === was.seat && whoseTurn(was, t) !== was.seat) {
            haptics.success();
            say(id, 'It’s your turn', TURN_NOTICE_MS);
          } else if (whoseTurn(was, t) === was.seat && next.rules?.turns && whoseTurn(was, next) !== was.seat) {
            // (Taken back, or skipped.)
            say(id, `It’s ${playerName(next, whoseTurn(was, next)!)}’s turn`, TURN_NOTICE_MS);
          }
          if (!turnedDown && !diff(toItems(t), toItems(next)).length) return;
          // Nothing's news on a table only just joined.
          const empty = !t.stacks.length && !t.pieces?.length && t.hands.every((h) => !h.length);
          // Back after others' moves: they're played one by one, instead of all shown at once.
          const replay = empty || turnedDown ? null : replayOf(next, items, missed, was.seat);
          // Replay plays all that's been missed, till something's done that isn't.
          if (!turnedDown && !empty && whatChanged(t, next).changed.length) {
            const record = records()[id];
            const replayFrom = returning ? before : undefined;
            if (record && record.replayFrom !== replayFrom) saveOnline({ ...records(), [id]: { ...record, replayFrom } });
          }
          const by = items.by;
          // (Whose it was isn't known for something of ours: someone else's, then.)
          const seat = typeof by === 'number' && by !== was.seat ? by : was.seat === 0 ? 1 : 0;
          const drags = turnedDown ? [] : takeDrags(id, t, next);
          const changes = turnedDown || empty || replay ? null : fromDrop(whatChanged(t, next), drags, t);
          // (Played back, it's said as it's played.)
          if (newUndo && !replay && !turnedDown) say(id, undoneText(playerName(next, newUndo.seat), newUndo.redo));
          // What to show first, then the table: it can reach the screen a moment before what's set after it.
          setState(id, { remote: was.remote + 1, endedTurn: undefined, ...(replay ? { replay } : {}), ...(changes?.changed.length ? { news: { ...changes, seat, by: Object.fromEntries([...changedBy].filter(([, s]) => s !== was.seat)), stamp: Date.now(), ...(newGrid ? { gridded: newGrid } : {}) } } : {}) });
          updateSandbox(next);
        },
        onCaughtUp: () => {
          missed = [];
          returning = false;
          sendName(id);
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
    const channel: RealtimeChannel = server()
      .channel(`online:${room}`, { config: { private: true, presence: { key: String(records()[id]?.seat ?? 0) } } })
      .on('broadcast', { event: 'live' }, ({ payload }) => {
        const heard = readLive(payload);
        if (heard && heard.seat !== records()[id]?.seat) showLive(id, heard.seat, heard.live);
      })
      .on('presence', { event: 'sync' }, () => setState(id, { here: Object.keys(channel.presenceState()).map(Number) }))
      .on('broadcast', { event: 'changed' }, () => check())
      .subscribe((s) => {
        if (s !== 'SUBSCRIBED') return;
        check();
        void channel.track({});
      });
    channels.set(id, channel);
    // (Not while the app's out of sight: what's done meanwhile is shown when it's back.)
    const check = () => {
      if (AppState.currentState !== 'active') return;
      void sync.pull();
      // (Who's there too, if it hasn't been asked just now.)
      if (Date.now() - askedSeats < SEATS_MS) return;
      askedSeats = Date.now();
      void findSeats(id);
    };
    const timer = setInterval(check, CHECK_MS);
    let askedSeats = 0;
    let leftAt = 0;
    const back = AppState.addEventListener('change', (s) => {
      if (s !== 'active') {
        leftAt ||= Date.now();
        if (s === 'background') void channel.untrack();
        keepPlace();
        return void server().auth.stopAutoRefresh();
      }
      if (leftAt && Date.now() - leftAt > AWAY_MS) {
        returning = true;
        // Nothing's done here till what others did is known, and played back.
        if (sync.ready) {
          setState(id, { status: 'connecting' });
          setTimeout(() => open.get(id) === sync && states.get(id)?.status === 'connecting' && setState(id, { status: 'offline' }), RETURN_MS);
        }
      }
      leftAt = 0;
      if (channel.state === 'joined') void channel.track({});
      void server().auth.startAutoRefresh();
      void sync.pull();
    });
    stops.push(() => {
      keepPlace();
      sync.close();
      if (open.get(id) === sync) open.delete(id);
      clearInterval(timer);
      back.remove();
      if (channels.get(id) === channel) channels.delete(id);
      void server().removeChannel(channel);
      clearLive(id);
      setState(id, { status: 'connecting', here: undefined });
    });
    void sync.pull();
  };

  void connect();
  return stop;
}

/** The table here that's in a room. */
export const tableOfRoom = (room: string) => Object.keys(records()).find((id) => records()[id].room === room && sandboxes().some((t) => t.id === id));
/** Whether a room's table is on screen. */
export const isRoomOpen = (room: string) => [...open.keys()].some((id) => records()[id]?.room === room);
/** Where this player's notifications go (see notify.ts). */
export async function keepDevice(token: string) {
  await signIn();
  await call('online_device', { device_token: token });
}

/** Saves a move made on an online table (from the table as it was, to as it is), and sends it. */
export function editOnline(base: SandboxTable, next: SandboxTable, how?: 'undo' | 'redo' | 'grid') {
  const sync = open.get(next.id);
  const view = sync?.view() ?? {};
  const decks = Object.fromEntries(Object.entries(view).filter(([k]) => k.startsWith('d:')));
  const seat = records()[next.id]?.seat ?? 0;
  const was = toItems(base);
  const now = toItems(next);
  // Laid out in a grid: which things, so they're marked together for the others.
  const gridded = how === 'grid' ? diff(was, now).flatMap((c) => (/^[sp]:/.test(c.key) && now[c.key] !== undefined ? [c.key] : [])) : [];
  const stamp = {
    by: seat,
    ...(how === 'undo' || how === 'redo' ? { u: { redo: how === 'redo', seat, at: Date.now() } } : {}),
    ...(gridded.length ? { g: { seat, at: Date.now(), keys: gridded } } : {}),
  };
  const ok = !!sync && sync.edit({ ...was, ...decks }, { ...now, ...decks, ...deckItems(next, view) }, stamp);
  if (ok) return updateSandbox(fromItems(next, sync.view()));
  haptics.warn();
  say(next.id, sync?.ready ? 'Someone else moved that first' : 'Still connecting');
  // Where this phone's looking is its own, all the same.
  const kept = sandboxes().find((t) => t.id === next.id);
  if (kept) updateSandbox({ ...kept, camera: next.camera });
}

/** Changes an online table's rules (from as they are by now). */
export function changeRules(id: string, change: OnlineRules) {
  const t = sandboxes().find((x) => x.id === id);
  if (t) editOnline(t, { ...t, rules: withRules(t.rules ?? {}, change) });
}

/** Whose turn it is (their seat), or null if the table's players don't take turns. */
export function whoseTurn(online: OnlineRecord, t: SandboxTable): number | null {
  if (!t.rules?.turns) return null;
  return turnAmong(t.rules, playersAt(online), t.turnOf);
}

/** Who's playing, in the order they take turns (if they do). */
export const playersInOrder = (online: OnlineRecord, t: SandboxTable) => (t.rules?.turns ? inTurnOrder(t.rules, playersAt(online)) : playersAt(online));

/** It's the next player's turn. */
export function endTurn(id: string) {
  const state = states.get(id);
  const t = sandboxes().find((x) => x.id === id);
  const seat = state && t ? whoseTurn(state, t) : null;
  if (!state || !t || seat === null) return;
  const players = playersInOrder(state, t);
  if (players.length < 2) return say(id, 'No one else has joined');
  editOnline(t, { ...t, turnOf: players[(players.indexOf(seat) + 1) % players.length] });
  setState(id, { endedTurn: seat === state.seat });
  haptics.tick();
}

/** Takes back ending their turn. */
export function takeTurnBack(id: string) {
  const state = states.get(id);
  const t = sandboxes().find((x) => x.id === id);
  if (!state || !t) return;
  setState(id, { endedTurn: undefined });
  editOnline(t, { ...t, turnOf: state.seat });
  haptics.tick();
}

// ---- Chat (see chat.ts) ----

/** Sends a message; false if it can't be just now. */
export function sendChat(id: string, text: string): boolean {
  const sync = open.get(id);
  const seat = records()[id]?.seat;
  if (!sync?.ready || seat === undefined) {
    say(id, 'Still connecting');
    return false;
  }
  const change = chatChange(sync.view(), `${Date.now().toString(36)}${newId()}`, seat, text, Date.now());
  if (!change || !sync.edit(change.base, change.next)) return false;
  setState(id, { chat: chatIn(sync.view()) });
  return true;
}

/** The chat's been seen, up to this message. */
export function readChat(id: string, key: string) {
  const record = records()[id];
  if (record && record.chatRead !== key) keepRecord(id, { ...record, chatRead: key });
}

// ---- What's seen live (see live.ts) ----

const channels = new Map<string, RealtimeChannel>();

/** Shows the others what this player's doing (and this player too, if it's pointing or a reaction). */
export function sendLive(id: string, live: Live) {
  const seat = records()[id]?.seat;
  const channel = channels.get(id);
  if (seat === undefined) return;
  if (live.k === 'point' || live.k === 'pointed' || live.k === 'react') showLive(id, seat, live);
  if (channel?.state === 'joined') void channel.send({ type: 'broadcast', event: 'live', payload: { ...live, seat } });
}

/** The moves the server's kept, oldest first, and the table as it is now: for its history. Null if not connected. */
export async function historyOnline(id: string) {
  const sync = open.get(id);
  const state = states.get(id);
  const table = sandboxes().find((x) => x.id === id);
  if (!sync?.ready || !state || !table) return null;
  const moves = await call<Move[]>('online_history', { room_id: state.room, since: 0 });
  return { table, now: sync.view(), moves };
}

/** Opens the slider through everyone's moves: at the move `rev`, if one's been chosen. */
export async function timelineOnline(id: string, rev?: number) {
  try {
    const found = await historyOnline(id);
    const state = states.get(id);
    if (!found || !state || open.get(id)?.isPaused) return;
    const replay = timelineOf(found.table, found.now, found.moves, state.seat, Date.now(), rev);
    if (replay) setState(id, { replay });
    else say(id, 'No moves yet');
  } catch (e) {
    console.warn('Could not load the history', e);
    say(id, 'Couldn’t load the history');
  }
}

/**
 * Plays back the last moves others made: all those made while this player was away, or else those of the last few
 * seconds; or just the last of one player's.
 */
export async function replayOnline(id: string, seat?: number) {
  const sync = open.get(id);
  const state = states.get(id);
  const t = sandboxes().find((x) => x.id === id);
  if (!sync?.ready || !state || !t) return;
  try {
    const from = seat === undefined ? records()[id]?.replayFrom : undefined;
    const moves = await call<Move[]>('online_history', { room_id: state.room, since: from ?? 0 });
    const replay = replayOf(t, sync.view(), moves, state.seat, seat !== undefined ? { kind: 'run', seat } : from === undefined ? { kind: 'latest' } : undefined);
    // (Not if they've picked something up meanwhile.)
    if (sync.isPaused) return;
    if (replay) setState(id, { replay });
    else say(id, 'Nothing to replay');
  } catch (e) {
    console.warn('Could not replay', e);
    say(id, 'Couldn’t replay');
  }
}

/** Others' moves wait while something's being carried on this phone. */
export function pauseOnline(id: string, on: boolean) {
  holdLive(id, on);
  open.get(id)?.pause(on);
}
