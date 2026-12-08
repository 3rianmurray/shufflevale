import assert from 'node:assert/strict';
import { test } from 'node:test';

import { newSandbox } from '../sandbox.ts';
import type { SandboxStack, SandboxTable } from '../sandbox.ts';
import { whatChanged } from './changes.ts';
import { dragWithout, fromDrop, notYetDown, readLive } from './live.ts';

const card = (iid: string) => ({ iid, deckId: 'd', cardId: `c${iid}`, faceUp: false });
const stack = (id: string, x: number, ...ids: string[]): SandboxStack => ({ id, x, y: 0, angle: 0, cards: ids.map(card) });
const table = (...stacks: SandboxStack[]): SandboxTable => ({ ...newSandbox('t', 'x', 0), stacks });

test('only what makes sense is heard', () => {
  assert.deepEqual(readLive({ seat: 1, k: 'point', x: 1, y: 2 }), { seat: 1, live: { k: 'point', x: 1, y: 2 } });
  assert.deepEqual(readLive({ seat: 1, k: 'react', r: 'wow' }), { seat: 1, live: { k: 'react', r: 'wow' } });
  for (const bad of [null, 3, {}, { seat: 9, k: 'drop' }, { seat: 1, k: 'point', x: 'a', y: 2 }, { seat: 1, k: 'drag', things: 3, hide: [] }, { seat: 1, k: 'nope' }]) assert.equal(readLive(bad), null);
  const drag = readLive({ seat: 0, k: 'drag', things: [{ key: 's:a', x: 1, y: 2, angle: 0 }, { key: 'c', x: 1, y: 2, angle: 0 }, { key: 'p:b', x: NaN }], hide: ['1', 4] })!.live;
  assert.ok(drag.k === 'drag' && drag.things.length === 1 && drag.hide.length === 1);
});

test('what was dragged starts from where it was let go', () => {
  const before = table(stack('a', 0, '1', '2'), stack('b', 90, '3'));
  const after = table(stack('a', 0, '1'), stack('n', 50, '2'), stack('b', 90, '3'));
  const carried = { things: [{ key: 'c', x: 48, y: 1, angle: 5, cards: [card('2')] }], hide: ['2'] };
  assert.deepEqual(fromDrop(whatChanged(before, after), [carried], before).slides[0].from, { x: 48, y: 1, angle: 5 });
  assert.equal(fromDrop(whatChanged(before, after), [], before).slides[0].from.x, 0);
  const group = { things: [{ key: 's:a', x: 80, y: 0, angle: 0 }], hide: [] };
  const merged = fromDrop(whatChanged(before, table(stack('b', 90, '3', '1', '2'))), [group], before);
  assert.deepEqual(merged.flights.map((f) => f.from), [{ x: 80, y: 0, angle: 0 }, { x: 80, y: 0, angle: 0 }]);
});

test('a drag’s over once what’s dragged has moved, not when something else has', () => {
  const before = table(stack('a', 0, '1', '2'), stack('b', 90, '3'));
  const card2 = { things: [{ key: 'c', x: 48, y: 1, angle: 5, cards: [card('2')] }], hide: ['2'] };
  const whole = { things: [{ key: 's:b', x: 48, y: 1, angle: 5 }], hide: [] };
  const bMoved = table(stack('a', 0, '1', '2'), stack('b', 70, '3'));
  assert.deepEqual([notYetDown(card2, before, bMoved), notYetDown(whole, before, bMoved)], [true, false]);
  const twoMoved = table(stack('a', 0, '1'), stack('n', 50, '2'), stack('b', 90, '3'));
  assert.deepEqual([notYetDown(card2, before, twoMoved), notYetDown(whole, before, twoMoved)], [false, true]);
});

test('what’s picked up again isn’t shown twice', () => {
  const first = { things: [{ key: 's:a', x: 1, y: 1, angle: 0 }, { key: 's:b', x: 2, y: 1, angle: 0 }], hide: [] };
  const again = { things: [{ key: 's:b', x: 5, y: 1, angle: 0 }], hide: [] };
  assert.deepEqual(dragWithout(first, again)?.things.map((t) => t.key), ['s:a']);
  assert.equal(dragWithout(again, first), null);
  const one = { things: [{ key: 'c', x: 1, y: 1, angle: 0, cards: [card('2')] }], hide: ['2'] };
  assert.equal(dragWithout(one, one), null);
  assert.deepEqual(dragWithout(one, again), one);
});
