// A stopgap chat for online tables (for testing: it has none of what a public one would need). Each message is an item
// of the room's own (`c:<id>`), which isn't part of the table: it's kept with it, so it's there for whoever's away,
// and it can't be undone or played back. Pure logic here, so it can be tested.

import { isPicturePath } from './sync.ts';
import type { Items } from './sync.ts';

export interface ChatMessage {
  key: string;
  seat: number;
  text: string;
  /** When it was sent, by the sender's clock. */
  at: number;
}

/** The most characters in a message, and the most messages kept. */
export const CHAT_LENGTH = 200;
const KEPT = 50;

/** The messages among a room's items, oldest first. */
export function chatIn(items: Items): ChatMessage[] {
  return Object.entries(items)
    .flatMap(([key, v]) => {
      const m = v as Partial<ChatMessage> | null;
      if (!key.startsWith('c:') || !m || typeof m.text !== 'string' || typeof m.seat !== 'number' || typeof m.at !== 'number') return [];
      return [{ key, seat: m.seat, text: m.text.slice(0, CHAT_LENGTH), at: m.at }];
    })
    .sort((a, b) => a.at - b.at || (a.key < b.key ? -1 : 1));
}

/** The change that sends a message (and lets go of the oldest, if there are too many): null if there's nothing to say. */
export function chatChange(items: Items, id: string, seat: number, text: string, at: number): { base: Items; next: Items } | null {
  let said = text.trim().slice(0, CHAT_LENGTH);
  if (!said) return null;
  // (Never taken for a picture's path, to be sent as one.)
  if (isPicturePath(said)) said = `“${said}”`;
  const was = chatIn(items);
  const old = was.slice(0, Math.max(0, was.length - (KEPT - 1)));
  return { base: Object.fromEntries(old.map((m) => [m.key, items[m.key]])), next: { [`c:${id}`]: { seat, text: said, at } } };
}
