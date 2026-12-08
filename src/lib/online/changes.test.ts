import assert from 'node:assert/strict';
import { test } from 'node:test';

import { newPiece, newSandbox } from '../sandbox.ts';
import type { SandboxStack, SandboxTable } from '../sandbox.ts';
import { addMarks, between, offEdge, whatChanged } from './changes.ts';

const card = (iid: string, faceUp = false) => ({ iid, deckId: 'd', cardId: `c${iid}`, faceUp });
const stack = (id: string, x: number, ...ids: string[]): SandboxStack => ({ id, x, y: 0, angle: 0, cards: ids.map((i) => card(i)) });
const table = (...stacks: SandboxStack[]): SandboxTable => ({ ...newSandbox('t', 'x', 0), stacks });
const keys = (c: ReturnType<typeof whatChanged>) => c.changed.map((x) => x.key + (x.gone ? ' gone' : ''));

test('nothing changed, whatever order its fields came in', () => {
  const a = table(stack('a', 0, '1'));
  const b = table({ cards: [{ faceUp: false, cardId: 'c1', iid: '1', deckId: 'd' }], angle: 0, y: 0, x: 0, id: 'a' });
  assert.deepEqual(whatChanged(a, b), { slides: [], rolls: [], flipped: false, shuffles: [], changed: [] });
});

test('a moved stack slides from where it was', () => {
  const got = whatChanged(table(stack('a', 0, '1', '2')), table(stack('a', 90, '1', '2')));
  assert.deepEqual(got.slides, [{ key: 's:a', from: { x: 0, y: 0, angle: 0 }, cards: ['1', '2'] }]);
  assert.deepEqual(keys(got), ['s:a']);
});

test('a card taken off a pile slides from the pile, and only it is marked', () => {
  const got = whatChanged(table(stack('a', 0, '1', '2')), table(stack('a', 0, '1'), stack('n', 90, '2')));
  assert.deepEqual(got.slides, [{ key: 's:n', from: { x: 0, y: 0, angle: 0 }, cards: ['2'] }]);
  assert.deepEqual(keys(got), ['s:n']);
});

test('a card put on a pile: just it slides, onto it', () => {
  const got = whatChanged(table(stack('a', 0, '1'), stack('b', 90, '2')), table(stack('b', 90, '2', '1')));
  assert.deepEqual(got.slides, [{ key: 's:b', from: { x: 0, y: 0, angle: 0 }, cards: ['1'] }]);
  assert.deepEqual(keys(got), ['s:b']);
});

test('a card drawn into a hand: the pile’s marked, or where it was if that was the last', () => {
  assert.deepEqual(keys(whatChanged(table(stack('a', 0, '1', '2')), table(stack('a', 0, '1')))), ['s:a']);
  assert.deepEqual(keys(whatChanged(table(stack('a', 0, '1')), table())), ['s:a gone']);
});

test('a card played from a hand or flipped is marked, sliding from nowhere', () => {
  const played = whatChanged(table(), table(stack('a', 0, '1')));
  assert.deepEqual([played.slides.length, keys(played)], [0, ['s:a']]);
  const flipped = whatChanged(table(stack('a', 0, '1')), table({ ...stack('a', 0), cards: [card('1', true)] }));
  assert.deepEqual([flipped.slides.length, keys(flipped)], [0, ['s:a']]);
  assert.deepEqual([played.flipped, flipped.flipped], [false, true]);
});

test('a card turned over as it’s moved flips on its way', () => {
  const got = whatChanged(table(stack('a', 0, '1', '2')), table(stack('a', 0, '1'), { ...stack('n', 90), cards: [card('2', true)] }));
  assert.deepEqual(got.slides, [{ key: 's:n', from: { x: 0, y: 0, angle: 0 }, cards: ['2'], flip: true }]);
  assert.equal(got.flipped, true);
});

test('a shuffled stack is seen shuffled, even if it ends up as it was; put in order, it isn’t', () => {
  const a = stack('a', 0, '1', '2');
  const got = whatChanged(table(a), table({ ...a, shuffled: 1 }));
  assert.deepEqual([got.shuffles, keys(got), got.slides.length], [['a'], ['s:a'], 0]);
  assert.deepEqual(whatChanged(table(a), table(stack('a', 0, '2', '1'))).shuffles, []);
});

test('a rolled die tumbles rather than slides; a coin that lands as it was still flips; undone, it only slides', () => {
  const die = newPiece('die', 'p', { x: 5, y: 5 });
  const coin = newPiece('coin', 'c', { x: 50, y: 5 });
  const with_ = (...pieces: (typeof die)[]) => ({ ...table(), pieces });
  const thrown = { ...die, x: 45, rolled: 1 };
  const got = whatChanged(with_(die, coin), with_(thrown, { ...coin, rolled: 1 }));
  assert.deepEqual(got.slides, []);
  assert.deepEqual(got.rolls, [
    { id: 'p', kind: 'die', dx: 40, dy: 0, to: { x: 45, y: 5 } },
    { id: 'c', kind: 'coin', dx: 0, dy: 0, to: { x: 50, y: 5 } },
  ]);
  assert.deepEqual(keys(got), ['p:p', 'p:c']);
  const back = whatChanged(with_(thrown), with_(die));
  assert.deepEqual([back.rolls.length, back.slides.length], [0, 1]);
});

test('pieces: moved, changed and gone, but not locked', () => {
  const p = newPiece('counter', 'p', { x: 5, y: 5 });
  const with_ = (...pieces: (typeof p)[]) => ({ ...table(), pieces });
  assert.equal(whatChanged(with_(p), with_({ ...p, x: 50 })).slides.length, 1);
  assert.deepEqual(keys(whatChanged(with_(p), with_({ ...p, value: p.value + 1 }))), ['p:p']);
  assert.deepEqual(keys(whatChanged(with_(p), with_())), ['p:p gone']);
  assert.deepEqual(keys(whatChanged(with_(p), with_({ ...p, locked: true }))), []);
});

test('a thing moved twice before it’s seen is one mark, from where it first was', () => {
  const at = (x: number) => ({ x, y: 0, angle: 0 });
  const once = addMarks([], [{ key: 's:a', from: at(1) }], 1, 1);
  const twice = addMarks(once, [{ key: 's:a', from: at(2) }], 1, 2);
  assert.equal(twice.length, 1);
  assert.equal(twice[0].from?.x, 1);
  assert.notEqual(twice[0].id, once[0].id);
});

test('sliding turns the short way, and starts and ends where it should', () => {
  const from = { x: 0, y: 0, angle: 170 };
  const to = { x: 10, y: 0, angle: -170 };
  assert.deepEqual(between(from, to, 1), to);
  assert.equal(between(from, to, 0.5).angle, -180);
});

test('which edge something’s off', () => {
  const space = { left: 0, right: 100, top: 0, bottom: 100 };
  assert.equal(offEdge({ x: 50, y: 50 }, space), null);
  assert.equal(offEdge({ x: -10, y: 50 }, space), 'left');
  assert.equal(offEdge({ x: 120, y: 190 }, space), 'bottom');
});
