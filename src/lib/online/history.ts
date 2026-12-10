// An online table's history: the moves the server kept, each put into words ("Steven rolled a 5"). Nothing's said
// of a card that couldn't be seen. Pure logic here, so it can be tested.

import type { SandboxCard, SandboxTable, TablePiece } from '../sandbox';
import { whatChanged } from './changes.ts';
import { put } from './replay.ts';
import type { Move } from './replay.ts';
import { fromItems, undoneIn } from './sync.ts';
import type { Items } from './sync.ts';

export interface Entry {
  /** The first and last of the moves it's made of (their revisions), to play them back. */
  from: number;
  to: number;
  seat: number;
  at?: number;
  /** What was done, to follow the player's name: "rolled a 5". */
  text: string;
}

interface Who {
  /** This player's seat. */
  me: number;
  name: (seat: number) => string;
  cardName: (card: SandboxCard) => string | undefined;
}

/** The same thing done again within this long is one line (a die shaken, a counter counted up). */
const SAME_MS = 10000;

const many = (n: number, one: string, more = `${one}s`) => (n === 1 ? `a ${one}` : `${n} ${more}`);

function noun(p: TablePiece): string {
  if (p.kind === 'die') return `a d${p.sides ?? 6}`;
  if (p.kind === 'art') return 'a picture';
  if (p.kind === 'text') return 'a text label';
  if (p.label && ['counter', 'zone', 'spot', 'marker', 'timer'].includes(p.kind)) return `“${p.label}”`;
  return `a ${p.kind === 'spot' ? 'card spot' : p.kind === 'score' ? 'score pad' : p.kind}`;
}

/** What was done between two tables, and what it was done to (the same again is joined to it). Null: nothing to say. */
export function describe(before: SandboxTable, after: SandboxTable, seat: number, who: Who): { text: string; to: string } | null {
  const changes = whatChanged(before, after);
  const piecesWere = new Map((before.pieces ?? []).map((p) => [p.id, p]));
  const pieces = after.pieces ?? [];

  if (changes.rolls.length) {
    const rolled = changes.rolls.flatMap((r) => pieces.find((p) => p.id === r.id) ?? []);
    const dice = rolled.filter((p) => p.kind === 'die');
    const text = dice.length
      ? dice.length === 1
        ? `rolled a ${dice[0].value} on a d${dice[0].sides ?? 6}`
        : `rolled ${dice.length} dice: ${dice.map((d) => d.value).join(', ')}`
      : rolled[0]?.kind === 'coin'
        ? `flipped ${many(rolled.length, 'coin')}`
        : 'spun the spinner';
    return { text, to: `roll:${rolled.map((p) => p.id).sort().join()}` };
  }
  if (changes.shuffles.length) {
    const cards = after.stacks.filter((s) => changes.shuffles.includes(s.id)).reduce((n, s) => n + s.cards.length, 0);
    return { text: `shuffled ${many(cards, 'card')}`, to: `shuffle:${changes.shuffles.join()}` };
  }

  const onTable = (t: SandboxTable) => new Map(t.stacks.flatMap((s) => s.cards.map((c) => [c.iid, { card: c, stack: s }] as const)));
  const were = onTable(before);
  const are = onTable(after);
  const held = (t: SandboxTable) => new Map(t.hands.flatMap((h, i) => h.map((c) => [c.iid, i] as const)));
  const heldWere = held(before);
  const heldAre = held(after);

  const gained = [...heldAre].filter(([iid, hand]) => heldWere.get(iid) !== hand);
  if (gained.length) {
    const hands = [...new Set(gained.map(([, hand]) => hand))];
    const cards = many(gained.length, 'card');
    const to = hands.length === 1 ? (hands[0] === seat ? '' : hands[0] === who.me ? 'you' : who.name(hands[0])) : null;
    return { text: to === '' ? `drew ${cards}` : to === null ? `dealt ${cards}` : `gave ${to} ${cards}`, to: `hand:${hands.join()}` };
  }
  const played = [...heldWere.keys()].filter((iid) => !heldAre.has(iid) && are.has(iid)).map((iid) => are.get(iid)!.card);
  if (played.length) {
    const seen = played.length === 1 && played[0].faceUp ? who.cardName(played[0]) : undefined;
    return { text: `played ${seen ?? many(played.length, 'card')}`, to: `play:${played.map((c) => c.iid).join()}` };
  }
  const trashed = (after.trash?.length ?? 0) - (before.trash?.length ?? 0);
  if (trashed > 0) return { text: `removed ${many(trashed, 'card')}`, to: 'trash' };
  const bagged = new Set([...(before.pieces ?? []), ...pieces].flatMap((p) => p.cards ?? []).map((c) => c.iid));
  const added = [...are.keys()].filter((iid) => !were.has(iid) && !heldWere.has(iid) && !bagged.has(iid));
  if (added.length) return { text: `added ${many(added.length, 'card')}`, to: 'add' };

  const turned = [...are].filter(([iid, { card }]) => were.has(iid) && were.get(iid)!.card.faceUp !== card.faceUp).map(([, { card }]) => card);
  if (turned.length) {
    const seen = turned.length === 1 && turned[0].faceUp ? who.cardName(turned[0]) : undefined;
    const text = turned.length > 1 ? `turned over ${turned.length} cards` : turned[0].faceUp ? `turned over ${seen ?? 'a card'}` : 'turned a card face down';
    return { text, to: `turn:${turned.map((c) => c.iid).join()}` };
  }

  const fresh = pieces.filter((p) => !piecesWere.has(p.id));
  if (fresh.length) return { text: `added ${fresh.length === 1 ? noun(fresh[0]) : `${fresh.length} pieces`}`, to: 'new' };
  const here = new Set(pieces.map((p) => p.id));
  const gone = (before.pieces ?? []).filter((p) => !here.has(p.id));
  if (gone.length) return { text: `removed ${gone.length === 1 ? noun(gone[0]) : `${gone.length} pieces`}`, to: 'gone' };

  const counted = pieces.filter((p) => piecesWere.has(p.id) && piecesWere.get(p.id)!.value !== p.value);
  if (counted.length === 1) {
    const p = counted[0];
    const name = p.label ? `“${p.label}”` : `a ${p.kind === 'die' ? `d${p.sides ?? 6}` : p.kind}`;
    return { text: `changed ${name} from ${piecesWere.get(p.id)!.value} to ${p.value}`, to: `value:${p.id}` };
  }

  // Moved: cards now somewhere else, and pieces.
  const moved = [...are].filter(([iid, { stack }]) => {
    const was = were.get(iid)?.stack;
    return was && (was.id !== stack.id || Math.hypot(was.x - stack.x, was.y - stack.y) > 0.5);
  });
  const slid = changes.slides.filter((s) => s.key.startsWith('p:')).flatMap((s) => pieces.find((p) => `p:${p.id}` === s.key) ?? []);
  if (moved.length && !slid.length) return { text: `moved ${many(moved.length, 'card')}`, to: `move:${moved.map(([iid]) => iid).join()}` };
  if (slid.length) {
    const things = moved.length + slid.length;
    return { text: `moved ${things === 1 ? noun(slid[0]) : `${things} things`}`, to: `move:${slid.map((p) => p.id).join()}` };
  }
  return changes.changed.length ? { text: 'changed the table', to: `other:${changes.changed.map((c) => c.key).join()}` } : null;
}

/** The history, newest first: `now` is the room's items as they are, `moves` all those the server kept, oldest first. */
export function historyOf(local: SandboxTable, now: Items, moves: Move[], who: Who): Entry[] {
  const before: Items[] = [];
  let items = now;
  for (let i = moves.length - 1; i >= 0; i--) {
    items = put(items, moves[i].changes, 'was');
    before[i] = items;
  }
  const tables = moves.map((_, i) => fromItems(local, before[i]));
  const last = fromItems(local, now);
  const after = (i: number) => (i + 1 < moves.length ? tables[i + 1] : last);

  const entries: (Entry & { what?: string; start: number; times: number })[] = [];
  moves.forEach((m, i) => {
    const line = (text: string, what?: string) => entries.push({ from: m.rev, to: m.rev, seat: m.seat, at: m.at, text, what, start: i, times: 1 });
    const undone = undoneIn(m.changes.find((c) => c.key === 'u')?.now);
    if (undone) return void line(undone.redo ? 'redid a move' : 'undid a move');
    const done = describe(tables[i], after(i), m.seat, who);
    if (!done) {
      if (m.changes.some((c) => c.key === 'm:turnOf')) line('ended a turn');
      return;
    }
    const prev = entries[entries.length - 1];
    if (prev?.what === done.to && prev.seat === m.seat && m.at !== undefined && prev.at !== undefined && m.at - prev.at <= SAME_MS) {
      // From how it was before the first of them, to how it is after this one.
      const whole = describe(tables[prev.start], after(i), m.seat, who);
      prev.times += 1;
      prev.to = m.rev;
      prev.at = m.at;
      prev.text = whole?.text ?? done.text;
      return;
    }
    line(done.text, done.to);
  });
  return entries
    .map(({ from, to, seat, at, text, what, times }) => ({ from, to, seat, at, text: what?.startsWith('roll:') && times > 1 ? `${text} (rolled ${times} times)` : text }))
    .reverse();
}

/** How long ago, in a few words. */
export function ago(at: number | undefined, now: number): string {
  if (at === undefined) return '';
  const minutes = Math.floor((now - at) / 60000);
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hr ago`;
  const days = Math.floor(hours / 24);
  return days === 1 ? 'Yesterday' : `${days} days ago`;
}
