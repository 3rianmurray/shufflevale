import assert from 'node:assert/strict';
import { test } from 'node:test';

import { addDie, diceGrid, diceTotal, MAX_KIT_DICE, newDicePage, removeDie, rollKit, toggleHold } from './kit.ts';

let n = 0;
const newId = () => `id${n++}`;

test('a new dice page has two six-sided dice', () => {
  const page = newDicePage(newId);
  assert.deepEqual(page.dice.map((d) => d.sides), [6, 6]);
});

test('held dice are not rolled, and are the last to be taken away', () => {
  let page = addDie(newDicePage(newId), 'big', 20);
  page = toggleHold(page, 'big');
  const rolled = rollKit(page, () => 0);
  assert.deepEqual(rolled.dice.map((d) => d.value), [1, 1, 20]);
  assert.equal(diceTotal(rolled), 22);
  assert.deepEqual(removeDie(rolled).dice.map((d) => d.sides), [6, 20]);
});

test('a page holds only so many dice, and can be emptied', () => {
  let page = newDicePage(newId);
  for (let i = 0; i < 40; i++) page = addDie(page, newId(), 6);
  assert.equal(page.dice.length, MAX_KIT_DICE);
  for (let i = 0; i < 40; i++) page = removeDie(page);
  assert.equal(page.dice.length, 0);
});

test('dice lie within their area, without overlapping', () => {
  for (const count of [1, 2, 5, 6, 13, 20]) {
    const { size, at } = diceGrid(count, 360, 420);
    assert.equal(at.length, count);
    for (const [i, a] of at.entries()) {
      assert.ok(a.x - size / 2 >= 0 && a.x + size / 2 <= 360 && a.y - size / 2 >= 0 && a.y + size / 2 <= 420);
      for (const b of at.slice(i + 1)) assert.ok(Math.hypot(a.x - b.x, a.y - b.y) >= size);
    }
  }
});
