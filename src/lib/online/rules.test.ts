import assert from 'node:assert/strict';
import { test } from 'node:test';

import { newPiece, newSandbox } from '../sandbox.ts';
import type { SandboxStack, SandboxTable, TablePiece } from '../sandbox.ts';
import { notAllowed, withRules } from './rules.ts';

const card = (iid: string, faceUp = false) => ({ iid, deckId: 'd', cardId: `c${iid}`, faceUp });
const stack = (id: string, ...ids: string[]): SandboxStack => ({ id, x: 0, y: 0, angle: 0, cards: ids.map((i) => card(i)) });
const table = (stacks: SandboxStack[], pieces: TablePiece[] = [], hands = [[], [], [], []] as string[][]): SandboxTable => ({
  ...newSandbox('t', 'x', 0),
  stacks,
  pieces,
  hands: hands.map((h) => h.map((i) => card(i))),
});
const piece = (kind: Parameters<typeof newPiece>[0], id: string) => ({ ...newPiece(kind, id, { x: 0, y: 0 } as never), id, kind }) as TablePiece;

test('rules back to the usual are left out', () => {
  assert.deepEqual(withRules({ handsOff: true, hosts: [1] }, { handsOff: false, hosts: [], noAdd: true }), { noAdd: true });
});

test('with no rules, anything but others’ hands', () => {
  assert.equal(notAllowed({}, 1, table([stack('a', '1')]), table([])), null);
  assert.equal(notAllowed({}, 1, table([], [], [[], ['1'], [], []]), table([stack('a', '1')])), null);
  assert.notEqual(notAllowed({}, 1, table([], [], [['1'], [], [], []]), table([stack('a', '1')])), null);
  assert.equal(notAllowed({ handsOpen: true }, 1, table([], [], [['1'], [], [], []]), table([stack('a', '1')])), null);
});

test('a card can be given to another hand, but its cards not moved about', () => {
  const was = table([stack('a', '3')], [], [['1', '2'], [], [], []]);
  assert.equal(notAllowed({}, 1, was, table([], [], [['1', '3', '2'], [], [], []])), null);
  assert.notEqual(notAllowed({}, 1, was, table([stack('a', '3')], [], [['2', '1'], [], [], []])), null);
  const flipped = { ...was, hands: [[card('1', true), card('2')], [], [], []] };
  assert.notEqual(notAllowed({}, 1, was, flipped), null);
});

test('adding and removing, but dice', () => {
  const rules = { noAdd: true };
  const was = table([stack('a', '1', '2')], [piece('counter', 'c')]);
  assert.equal(notAllowed(rules, 1, was, table([stack('a', '1')], [piece('counter', 'c')], [[], ['2'], [], []])), null);
  assert.equal(notAllowed(rules, 1, was, { ...was, pieces: [...was.pieces!, piece('die', 'x')] }), null);
  assert.match(notAllowed(rules, 1, was, { ...was, pieces: [...was.pieces!, piece('counter', 'x')] })!, /add/);
  assert.match(notAllowed(rules, 1, was, { ...was, pieces: [] })!, /take/);
  assert.match(notAllowed(rules, 1, was, { ...was, stacks: [stack('a', '1')], trash: [card('2')] })!, /take/);
});

test('into a bag isn’t off the table, and a supply gives out what it likes', () => {
  const bag = piece('bag', 'b');
  const was = table([stack('a', '1')], [bag]);
  assert.equal(notAllowed({ noAdd: true }, 1, was, table([], [{ ...bag, items: [{ card: card('1') }] }])), null);
  const supply = { ...bag, supply: { piece: piece('meeple', 'm') } };
  assert.equal(notAllowed({ noAdd: true }, 1, table([], [supply]), table([], [supply, piece('meeple', 'n')])), null);
});

test('unlocking', () => {
  const locked = { ...stack('a', '1'), locked: true };
  assert.notEqual(notAllowed({ noUnlock: true }, 1, table([locked]), table([stack('a', '1')])), null);
  assert.equal(notAllowed({ noUnlock: true }, 1, table([stack('a', '1')]), table([locked])), null);
  assert.equal(notAllowed({}, 1, table([locked]), table([stack('a', '1')])), null);
  const grouped = { ...table([{ ...stack('a', '1'), group: 'g' }]), lockedGroups: ['g'] };
  assert.notEqual(notAllowed({ noUnlock: true }, 1, grouped, { ...grouped, lockedGroups: undefined }), null);
  assert.notEqual(notAllowed({ noUnlock: true }, 1, grouped, { ...grouped, stacks: [stack('a', '1')] }), null);
});
