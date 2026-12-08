// Other players' decks, on the online tables they're used on: kept with the table, never among this player's own
// decks, and gone when the table is. Their pictures are downloaded as they're needed (see fetchPictures in room.ts).
import { File, Paths } from 'expo-file-system';
import { useSyncExternalStore } from 'react';

import type { SandboxCard, SandboxTable } from '../sandbox';
import { deleteImage, loadOnlineDecks, saveOnlineDecks } from '../storage';
import type { OnlineDecks } from '../storage';
import type { Deck } from '../types';

let saved: Record<string, OnlineDecks> | null = null;
const all = () => (saved ??= loadOnlineDecks());
const listeners = new Set<() => void>();
/** Pictures known to be on this phone. */
const here = new Set<string>();
const shown = new Map<string, Deck[]>();
const NONE: Deck[] = [];

export function isHere(path: string) {
  if (here.has(path)) return true;
  if (!new File(Paths.document, path).exists) return false;
  here.add(path);
  return true;
}

function changed(id: string) {
  shown.delete(id);
  listeners.forEach((l) => l());
}

const entry = (id: string): OnlineDecks => all()[id] ?? { decks: [], files: [] };
function keep(id: string, next: OnlineDecks) {
  saved = { ...all(), [id]: next };
  saveOnlineDecks(saved);
}

/** A picture not here yet: nothing's at this path, so its card's drawn blank. (Still a PNG, if it's see-through.) */
const waiting = (path: string) => (/\.png$/i.test(path) ? 'online-waiting.png' : 'online-waiting.jpg');
const ifHere = (path: string) => (isHere(path) ? path : waiting(path));

/** A table's decks of other players', as they can be drawn now. */
function decksFor(id: string): Deck[] {
  const { decks } = entry(id);
  if (!decks.length) return NONE;
  if (!shown.has(id)) {
    shown.set(
      id,
      decks.map((d) => ({
        ...d,
        backImage: d.backImage && ifHere(d.backImage),
        cards: d.cards.map((c) => ({ ...c, image: ifHere(c.image), ...(c.back ? { back: ifHere(c.back) } : {}) })),
      })),
    );
  }
  return shown.get(id)!;
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

export const useGuestDecks = (id: string) => useSyncExternalStore(subscribe, () => decksFor(id));

/** Adds another player's deck to a table. */
export function addGuestDeck(id: string, deck: Deck) {
  const was = entry(id);
  if (was.decks.some((d) => d.id === deck.id)) return;
  keep(id, { ...was, decks: [...was.decks, deck] });
  changed(id);
}

/** Pictures have been downloaded for a table. */
export function picturesCame(id: string, paths: string[]) {
  if (!paths.length) return;
  for (const p of paths) here.add(p);
  const was = entry(id);
  keep(id, { ...was, files: [...new Set([...was.files, ...paths])] });
  changed(id);
}

/** How far down a stack its cards' pictures are fetched, ready to be drawn. */
const READY = 3;

/** The pictures a player needs now, of other players' cards: what's in their hand, what's on top, and `also` these. */
export function picturesNeeded(id: string, t: SandboxTable, seat: number, also: SandboxCard[]): string[] {
  const { decks } = entry(id);
  if (!decks.length) return [];
  const byId = new Map(decks.map((d) => [d.id, { deck: d, cards: new Map(d.cards.map((c) => [c.id, c])) }]));
  const paths = new Set<string>();
  for (const c of [...(t.hands[seat] ?? []), ...also, ...t.stacks.flatMap((s) => s.cards.slice(-READY))]) {
    const found = byId.get(c.deckId);
    const card = found?.cards.get(c.cardId);
    for (const p of [card?.image, card?.back, found?.deck.backImage]) if (p) paths.add(p);
  }
  return [...paths].filter((p) => !isHere(p));
}

/** Deletes the pictures downloaded for a table (they come again if it's opened), but any `used` elsewhere. */
export function dropPictures(id: string, used: (except: string) => Set<string>) {
  const was = entry(id);
  if (!was.files.length) return;
  const others = used(id);
  for (const p of was.files) {
    if (others.has(p)) continue;
    deleteImage(p);
    here.delete(p);
  }
  keep(id, { ...was, files: [] });
  changed(id);
}

/** A table's no longer shared: other players' decks go from it, with their pictures. */
export function dropGuestDecks(id: string, used: (except: string) => Set<string>) {
  dropPictures(id, used);
  const { [id]: _gone, ...rest } = all();
  saved = rest;
  saveOnlineDecks(rest);
  changed(id);
}

/** Everything other tables have, but one (to tell what's still used). */
export const guestDecksBut = (id: string) => Object.entries(all()).filter(([k]) => k !== id);
