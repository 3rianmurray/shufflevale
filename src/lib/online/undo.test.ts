import assert from 'node:assert/strict';
import { test } from 'node:test';

import { newSandbox } from '../sandbox.ts';
import type { SandboxStack, SandboxTable } from '../sandbox.ts';
import { undoMove } from './undo.ts';

const card = (iid: string) => ({ iid, deckId: 'd', cardId: `c${iid}`, faceUp: false });
const stack = (id: string, x: number, ...ids: string[]): SandboxStack => ({ id, x, y: 0, angle: 0, cards: ids.map(card) });
const table = (stacks: SandboxStack[], hand: string[] = [], theirs: string[] = []): SandboxTable => ({ ...newSandbox('t', 'x', 0), stacks, hands: [hand.map(card), theirs.map(card), [], []] });
const xs = (t: SandboxTable | null) => t && Object.fromEntries(t.stacks.map((s) => [s.id, s.x]));

test('my move’s undone, and made again; theirs since stays', () => {
  const before = table([stack('a', 0, '1'), stack('b', 10, '2')]);
  const after = table([stack('a', 50, '1'), stack('b', 10, '2')]);
  const now = table([stack('a', 50, '1'), stack('b', 99, '2')]);
  const undone = undoMove(now, { before, after });
  assert.deepEqual(xs(undone), { a: 0, b: 99 });
  assert.deepEqual(xs(undoMove(undone!, { before: after, after: before })), { a: 50, b: 99 });
});

test('not if they’ve moved it since; and nothing to undo if it never happened', () => {
  const before = table([stack('a', 0, '1')]);
  const after = table([stack('a', 50, '1')]);
  assert.equal(undoMove(table([stack('a', 70, '1')]), { before, after }), null);
  assert.equal(undoMove(table([]), { before, after }), null);
  assert.equal(undoMove(before, { before, after }), before);
});

test('a card drawn goes back, though I’ve been given another', () => {
  const before = table([stack('a', 0, '1', '2')]);
  const after = table([stack('a', 0, '1')], ['2']);
  const undone = undoMove(table([stack('a', 0, '1')], ['2', '9'], ['8']), { before, after })!;
  assert.deepEqual([undone.hands[0].map((c) => c.iid), undone.hands[1].map((c) => c.iid), undone.stacks[0].cards.length], [['9'], ['8'], 2]);
  // But not once I’ve played it.
  assert.equal(undoMove(table([stack('a', 0, '1'), stack('n', 5, '2')]), { before, after }), null);
});

test('a stack taken to pieces comes back, under what they’ve put down', () => {
  const before = table([stack('a', 0, '1'), stack('b', 10, '2')]);
  const after = table([stack('b', 10, '2', '1')]);
  const undone = undoMove(table([stack('b', 10, '2', '1'), stack('c', 70, '3')]), { before, after })!;
  assert.deepEqual(undone.stacks.map((s) => s.id), ['a', 'b', 'c']);
});
