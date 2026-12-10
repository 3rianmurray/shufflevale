import assert from 'node:assert/strict';
import { test } from 'node:test';

import { newPiece, newSandbox } from '../sandbox.ts';
import type { SandboxTable } from '../sandbox.ts';
import { ago, historyOf } from './history.ts';
import { timelineOf } from './replay.ts';
import type { Move } from './replay.ts';
import { addMarks } from './changes.ts';
import { diff, griddedIn, toItems } from './sync.ts';

const ME = 0;
const YOU = 1;
const start: SandboxTable = {
  ...newSandbox('t', 'x', 0),
  stacks: [{ id: 'a', x: 0, y: 0, angle: 0, cards: ['1', '2', '3'].map((iid) => ({ iid, deckId: 'd', cardId: iid, faceUp: false })) }],
  pieces: [newPiece('die', 'd', { x: 300, y: 300 }), { ...newPiece('counter', 'c', { x: 5, y: 500 }), label: 'Lives' }],
};
const roll = (value: number, rolled: number) => (t: SandboxTable): SandboxTable => ({ ...t, pieces: t.pieces?.map((p) => (p.id === 'd' ? { ...p, value, rolled } : p)) });
const count = (value: number) => (t: SandboxTable): SandboxTable => ({ ...t, pieces: t.pieces?.map((p) => (p.id === 'c' ? { ...p, value } : p)) });
const draw = (seat: number) => (t: SandboxTable): SandboxTable => ({
  ...t,
  stacks: [{ ...t.stacks[0], cards: t.stacks[0].cards.slice(0, -1) }],
  hands: t.hands.map((h, i) => (i === seat ? [...h, t.stacks[0].cards.at(-1)!] : h)),
});
const turnUp = (t: SandboxTable): SandboxTable => ({ ...t, stacks: [{ ...t.stacks[0], cards: t.stacks[0].cards.map((c, i, all) => (i === all.length - 1 ? { ...c, faceUp: true } : c)) }] });

function played(...made: [number, number, (t: SandboxTable) => SandboxTable][]) {
  let table = start;
  const moves = made.map(([seat, seconds, fn], i): Move => {
    const was = toItems(table);
    table = fn(table);
    return { rev: i + 1, seat, at: seconds * 1000, changes: diff(was, toItems(table)).map((c) => ({ key: c.key, was: was[c.key] ?? null, now: c.value })) };
  });
  return { table, now: toItems(table), moves };
}
const who = { me: ME, name: (s: number) => `P${s}`, cardName: () => 'Ace' };
const lines = (p: ReturnType<typeof played>) => historyOf(p.table, p.now, p.moves, who).map((e) => [e.seat, e.text]);

test('each move is said in words, newest first', () => {
  const p = played([YOU, 0, draw(YOU)], [ME, 20, turnUp], [YOU, 40, count(3)]);
  assert.deepEqual(lines(p), [
    [YOU, 'changed “Lives” from 0 to 3'],
    [ME, 'turned over Ace'],
    [YOU, 'drew a card'],
  ]);
});

test('a die shaken, or a counter counted up, is one line', () => {
  const p = played([YOU, 0, roll(2, 1)], [YOU, 1, roll(4, 2)], [YOU, 2, roll(5, 3)], [YOU, 60, count(1)], [YOU, 61, count(2)]);
  assert.deepEqual(lines(p), [
    [YOU, 'changed “Lives” from 0 to 2'],
    [YOU, 'rolled a 5 on a d6 (rolled 3 times)'],
  ]);
});

test('a card drawn is never named', () => {
  const p = played([YOU, 0, draw(ME)]);
  assert.deepEqual(lines(p), [[YOU, 'gave you a card']]);
});

test('the slider has everyone’s moves, and opens before what’s new', () => {
  const p = played([ME, 0, count(1)], [YOU, 20, draw(YOU)], [YOU, 40, roll(2, 1)], [YOU, 41, roll(6, 2)]);
  const r = timelineOf(p.table, p.now, p.moves, ME, 0);
  // (The die shaken is one step.)
  assert.deepEqual(r?.frames.map((f) => f.rev), [1, 2, 4]);
  assert.equal(r?.scrub?.step, 0);
  assert.equal(timelineOf(p.table, p.now, p.moves, YOU, 0)?.scrub?.step, 2);
  assert.equal(timelineOf(p.table, p.now, p.moves, 2, 0)?.scrub?.step, -1);
  assert.equal(timelineOf(p.table, p.now, p.moves, ME, 0, 2)?.scrub?.step, 1);
});

test('things laid out in a grid are marked together; others aren’t', () => {
  const marks = addMarks([], [{ key: 'p:a' }, { key: 'p:b' }, { key: 's:c' }], YOU, 7, ['p:a', 'p:b']);
  assert.deepEqual(marks.map((m) => m.box), [`${YOU}:7`, `${YOU}:7`, undefined]);
  assert.deepEqual(griddedIn({ seat: 1, at: 5, keys: ['p:a', 3] }), { seat: 1, at: 5, keys: ['p:a'] });
  assert.equal(griddedIn({ seat: 1 }), null);
});

test('how long ago', () => {
  assert.deepEqual([ago(0, 30000), ago(0, 5 * 60000), ago(0, 3 * 3600000), ago(0, 30 * 3600000)], ['Just now', '5 min ago', '3 hr ago', 'Yesterday']);
});
