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

/** The moves, each made at a time (in seconds). */
const timed = (moves: Move[], ...seconds: number[]) => moves.map((m, i) => ({ ...m, at: seconds[i] * 1000 }));
const THEM = 2;

test('the latest: the last ten seconds, up to the last move others made, whoever’s they are', () => {
  const { now, moves, table } = played([YOU, slide(10)], [THEM, slide(20)], [YOU, slide(30)], [THEM, slide(40)], [ME, slide(50)]);
  const r = replayOf(table, now, timed(moves, 0, 8, 12, 17, 60), ME, { kind: 'latest' });
  // (However busy it's been: no pause is waited for.)
  assert.equal(r?.start.stacks[0].x, 10);
  assert.deepEqual(xs(r), [20, 30, 40]);
  assert.deepEqual(r?.frames.map((f) => f.seat), [THEM, YOU, THEM]);
});

test('the latest after a pause is just the last thing', () => {
  const { now, moves, table } = played([YOU, slide(10)], [YOU, slide(20)], [YOU, slide(30)]);
  assert.deepEqual(xs(replayOf(table, now, timed(moves, 0, 5, 16), ME, { kind: 'latest' })), [30]);
});

test('one player’s last run: theirs alone, back to a pause of theirs', () => {
  const { now, moves, table } = played([YOU, slide(10)], [YOU, slide(20)], [THEM, count(4)], [YOU, slide(30)], [THEM, count(5)]);
  const r = replayOf(table, now, timed(moves, 0, 20, 25, 29, 60), ME, { kind: 'run', seat: YOU });
  assert.deepEqual(xs(r), [20, 30]);
  // What the other did meanwhile is there, but isn't a step.
  assert.equal(r?.frames[1].table.pieces?.[0].value, 4);
  assert.equal(replayOf(table, now, timed(moves, 0, 20, 25, 29, 60), ME, { kind: 'run', seat: 3 }), null);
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

test('rolled again and again quickly is one shake, at the pace it was done; after a pause, another', () => {
  const flip = (n: number) => (t: SandboxTable): SandboxTable => ({ ...t, pieces: t.pieces?.map((p) => ({ ...p, rolled: n })) });
  const { now, moves, table } = played([YOU, flip(1)], [YOU, flip(2)], [YOU, flip(3)], [YOU, flip(4)], [THEM, flip(5)]);
  const r = replayOf(table, now, timed(moves, 0, 0.3, 0.7, 5, 5.2), ME);
  assert.deepEqual(r?.frames.map((f) => f.again), [undefined, 300, 400, undefined, undefined]);
});

test('an undo is a step of its own, marked as one, even for something counted in place', () => {
  const { now, moves, table } = played([YOU, count(1)], [YOU, count(0)]);
  moves[1].changes.push({ key: 'u', was: null, now: { redo: false, seat: YOU, at: 5 } });
  const r = replayOf(table, now, moves, ME);
  assert.deepEqual(r?.frames.map((f) => f.undone), [undefined, 'undo']);
});

test('nothing to see: only mine, only a setting, or nothing', () => {
  for (const p of [played(), played([ME, slide(3)]), played([YOU, (t) => ({ ...t, background: 'x' })])]) {
    assert.equal(replayOf(p.table, p.now, p.moves, ME), null);
    assert.equal(replayOf(p.table, p.now, p.moves, ME, { kind: 'latest' }), null);
  }
});

test('a very long one plays just the latest', () => {
  const p = played(...Array.from({ length: 100 }, (_, i): [number, (t: SandboxTable) => SandboxTable] => [YOU, slide((i + 1) * 5)]));
  const r = replayOf(p.table, p.now, p.moves, ME);
  assert.equal(r?.frames.length, 60);
  assert.equal(r?.start.stacks[0].x, 200);
  assert.equal(xs(r)?.[0], 205);
});
