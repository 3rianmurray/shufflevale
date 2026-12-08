// Undoing one of this player's own moves on an online table, whatever the others have done since elsewhere on it.
// Pure logic here, so it can be tested.

import type { SandboxCard, SandboxTable } from '../sandbox.ts';
import { canonical, diff, fromItems, toItems } from './sync.ts';

/** A move: the table just before it, and just after. */
export interface Made {
  before: SandboxTable;
  after: SandboxTable;
}

const same = (a: unknown, b: unknown) => canonical(a) === canonical(b);

/** Every card on a table, wherever it is. */
const cardIds = (t: SandboxTable) => [...t.stacks.flatMap((s) => s.cards), ...t.hands.flat(), ...(t.trash ?? []), ...(t.pieces ?? []).flatMap((p) => p.cards ?? [])].map((c) => c.iid);

/** The cards of a hand (or the trash), a move on it undone: null if it can't be. Cards others have added stay. */
function undoCards(before: SandboxCard[], after: SandboxCard[], now: SandboxCard[]): SandboxCard[] | null {
  if (same(now, after)) return before;
  const ids = (cards: SandboxCard[]) => new Set(cards.map((c) => c.iid));
  const [was, is, has] = [ids(before), ids(after), ids(now)];
  const gained = after.filter((c) => !was.has(c.iid));
  const lost = before.filter((c) => !is.has(c.iid));
  if (!gained.length && !lost.length) return null;
  if (gained.some((c) => !has.has(c.iid)) || lost.some((c) => has.has(c.iid))) return null;
  const gone = ids(gained);
  const next = now.filter((c) => !gone.has(c.iid));
  for (const c of lost) next.splice(Math.min(before.indexOf(c), next.length), 0, c);
  return next;
}

/**
 * The table with a move undone: null if someone's since changed what it moved, or the very same table if there's
 * nothing to undo (it was turned down, say). Made again, with its before and after the other way round.
 */
export function undoMove(table: SandboxTable, { before, after }: Made): SandboxTable | null {
  const was = toItems(before);
  const is = toItems(after);
  const now = toItems(table);
  const items = { ...now };
  let did = false;
  let orders = false;
  for (const { key, value } of diff(is, was)) {
    if (key === 'so' || key === 'po') {
      orders = true;
      continue;
    }
    // (The table's settings aren't moves.)
    if (key.startsWith('m:') && key !== 'm:lockedGroups') continue;
    if (same(now[key], value)) continue;
    if (key === 't' || key.startsWith('h:')) {
      const cards = undoCards((was[key] ?? []) as SandboxCard[], (is[key] ?? []) as SandboxCard[], (now[key] ?? []) as SandboxCard[]);
      if (!cards) return null;
      items[key] = cards;
    } else {
      if (!same(now[key], is[key])) return null;
      if (value === null) delete items[key];
      else items[key] = value;
    }
    did = true;
  }
  if (orders) {
    for (const [order, prefix] of [['so', 's:'], ['po', 'p:']] as const) {
      const old = ((was[order] ?? []) as string[]).filter((id) => items[prefix + id]);
      const rest = ((now[order] ?? []) as string[]).filter((id) => items[prefix + id] && !old.includes(id));
      if (!same([...old, ...rest], now[order] ?? [])) did = true;
      items[order] = [...old, ...rest];
    }
  }
  if (!did) return table;
  // Every card just once, and none lost but those the move itself brought: it's gone somewhere else since, otherwise.
  const undone = fromItems(table, items);
  const left = cardIds(undone);
  const kept = new Set(left);
  if (kept.size !== left.length) return null;
  const old = new Set(cardIds(before));
  const made = new Set(cardIds(after).filter((id) => !old.has(id)));
  return cardIds(table).every((id) => kept.has(id) || made.has(id)) ? undone : null;
}
