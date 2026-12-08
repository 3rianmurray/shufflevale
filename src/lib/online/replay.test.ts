import assert from 'node:assert/strict';
import { test } from 'node:test';

import { newPiece, newSandbox } from '../sandbox.ts';
import type { SandboxTable } from '../sandbox.ts';
import { replayOf, whereOf } from './replay.ts';
import type { Move } from './replay.ts';
import { diff, toItems } from './sync.ts';

const ME = 0;
const YOU = 1;
const start: SandboxTable = {
  ...newSandbox('t', 'x', 0),
  stacks: [{ id: 'a', x: 0, y: 0, angle: 0, cards: ['1', '2'].map((iid) => ({ iid, deckId: 'd', cardId: iid, faceUp: false })) }],
  pieces: [newPiece('counter', 'p', { x: 5, y: 5 })],
};
const slide = (x: number) => (t: SandboxTable): SandboxTable => ({ ...t, stacks: t.stacks.map((s) => ({ ...s, x })) });
const count = (value: number) => (t: SandboxTable): SandboxTable => ({ ...t, pieces: t.pieces?.map((p) => ({ ...p, value })) });
const take = (t: SandboxTable): SandboxTable => ({ ...t, stacks: [], hands: t.hands.map((h, i) => (i === YOU ? t.stacks[0].cards : h)) });

/** The table after some moves, and the moves as the server keeps them. */
function played(...made: [number, (t: SandboxTable) => SandboxTable][]) {
  let table = start;
  const moves = made.map(([seat, fn], i): Move => {
    const was = toItems(table);
    table = fn(table);
    return { rev: i + 1, seat, changes: diff(was, toItems(table)).map((c) => ({ key: c.key, was: was[c.key] ?? null, now: c.value })) };
  });
  return { now: toItems(table), moves, table };
}
const xs = (r: ReturnType<typeof replayOf>) => r?.frames.map((f) => f.table.stacks[0]?.x);

test('each of others’ moves is a step, from how it was', () => {
  const { now, moves, table } = played([YOU, slide(10)], [YOU, slide(20)], [YOU, count(3)]);
  const r = replayOf(table, now, moves, ME);
  assert.equal(r?.start.stacks[0].x, 0);
  assert.deepEqual(xs(r), [10, 20, 20]);
  assert.equal(r?.frames[0].changes.slides[0].from.x, 0);
  assert.deepEqual(whereOf(r!.frames[2]), r!.frames[2].table.pieces![0]);
});

test('my own moves aren’t steps, but are there', () => {
  const { now, moves, table } = played([YOU, slide(10)], [ME, count(9)], [YOU, slide(20)]);
  const r = replayOf(table, now, moves, ME);
  assert.deepEqual(xs(r), [10, 20]);
  assert.equal(r?.frames[1].table.pieces?.[0].value, 9);
});

test('the last run: what others did since my move before it, not after', () => {
  const { now, moves, table } = played([YOU, slide(10)], [ME, slide(20)], [YOU, slide(30)], [YOU, slide(40)], [ME, slide(50)]);
  const r = replayOf(table, now, moves, ME, true);
  assert.equal(r?.start.stacks[0].x, 20);
  assert.deepEqual(xs(r), [30, 40]);
});

test('a counter counted up and up is one step; something taken off the table is one, where it was', () => {
  const { now, moves, table } = played([YOU, count(1)], [YOU, count(2)], [YOU, count(3)], [YOU, take]);
  const r = replayOf(table, now, moves, ME);
  assert.equal(r?.frames.length, 2);
  assert.equal(r?.frames[0].table.pieces?.[0].value, 3);
  assert.equal(whereOf(r!.frames[1])?.x, 0);
});

test('a coin flipped again and again is a step each time', () => {
  const flip = (n: number) => (t: SandboxTable): SandboxTable => ({ ...t, pieces: t.pieces?.map((p) => ({ ...p, rolled: n })) });
  const { now, moves, table } = played([YOU, flip(1)], [YOU, flip(2)], [YOU, flip(3)]);
  assert.equal(replayOf(table, now, moves, ME)?.frames.length, 3);
});

test('nothing to see: only mine, only a setting, or nothing', () => {
  for (const p of [played(), played([ME, slide(3)]), played([YOU, (t) => ({ ...t, background: 'x' })])]) {
    assert.equal(replayOf(p.table, p.now, p.moves, ME), null);
    assert.equal(replayOf(p.table, p.now, p.moves, ME, true), null);
  }
});

test('a very long one plays just the latest', () => {
  const p = played(...Array.from({ length: 100 }, (_, i): [number, (t: SandboxTable) => SandboxTable] => [YOU, slide((i + 1) * 5)]));
  const r = replayOf(p.table, p.now, p.moves, ME);
  assert.equal(r?.frames.length, 60);
  assert.equal(r?.start.stacks[0].x, 200);
  assert.equal(xs(r)?.[0], 205);
});
