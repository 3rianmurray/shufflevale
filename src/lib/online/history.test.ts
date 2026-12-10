import assert from 'node:assert/strict';
import { test } from 'node:test';

import { newPiece, newSandbox } from '../sandbox.ts';
import type { SandboxTable } from '../sandbox.ts';
import { ago, historyOf } from './history.ts';
import { replayOf } from './replay.ts';
import type { Move } from './replay.ts';
import { diff, toItems } from './sync.ts';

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

test('one line’s moves can be played back, one’s own too', () => {
  const p = played([ME, 0, count(1)], [YOU, 20, count(2)], [ME, 40, count(3)]);
  const r = replayOf(p.table, p.now, p.moves, ME, { kind: 'moves', from: 3, to: 3 });
  assert.equal(r?.frames.length, 1);
  assert.equal(r?.start.pieces?.find((x) => x.id === 'c')?.value, 2);
});

test('how long ago', () => {
  assert.deepEqual([ago(0, 30000), ago(0, 5 * 60000), ago(0, 3 * 3600000), ago(0, 30 * 3600000)], ['Just now', '5 min ago', '3 hr ago', 'Yesterday']);
});
