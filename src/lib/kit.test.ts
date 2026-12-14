import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  addDie,
  addPlayer,
  addRound,
  diceGrid,
  diceTotal,
  MAX_KIT_DICE,
  movePage,
  newTool,
  pageOrder,
  parseTime,
  pauseTimer,
  removeDie,
  rollKit,
  scoreTotals,
  setScore,
  setTimer,
  startTimer,
  timeLeft,
  toggleHold,
} from './kit.ts';
import type { DiceTool, KitTool } from './types';

let n = 0;
const newId = () => `id${n++}`;
const newDicePage = () => newTool('dice', newId) as DiceTool;

test('scores add up, round by round and player by player', () => {
  let sheet = newTool('score', newId) as Extract<KitTool, { kind: 'score' }>;
  sheet = addRound(addPlayer(sheet));
  sheet = setScore(setScore(sheet, 0, 2, 5), 1, 2, 7);
  assert.deepEqual(scoreTotals(sheet), [0, 0, 12]);
});

test('a timer counts down, pauses and starts again', () => {
  let timer = newTool('timer', newId) as Extract<KitTool, { kind: 'timer' }>;
  timer = startTimer(timer, 1000);
  assert.equal(timeLeft(timer, 11000), 50);
  timer = pauseTimer(timer, 11000);
  assert.equal(timeLeft(timer, 99000), 50);
  assert.equal(timeLeft(startTimer(timer, 100000), 110000), 40);
  assert.equal(timeLeft(setTimer(timer, 0), 0), 1);
});

test('a typed time is minutes and seconds, or minutes alone', () => {
  assert.deepEqual(['2:30', ':45', '5', '1.05', '', 'soon', '0'].map(parseTime), [150, 45, 300, 65, null, null, null]);
});

test('pages keep their order, with new ones after and gone ones dropped', () => {
  const tools = [{ id: 'x' }];
  assert.deepEqual(pageOrder({ deckIds: ['a', 'b'], tools }), ['a', 'b', 'x']);
  assert.deepEqual(pageOrder({ deckIds: ['a', 'b'], tools, order: ['x', 'gone', 'b'] }), ['x', 'b', 'a']);
});

test('a page moves to another place', () => {
  assert.deepEqual(movePage(['a', 'b', 'c'], 2, 0), ['c', 'a', 'b']);
  assert.deepEqual(movePage(['a', 'b', 'c'], 0, 1), ['b', 'a', 'c']);
  assert.deepEqual(movePage(['a', 'b', 'c'], 0, 3), ['a', 'b', 'c']);
});

test('a new dice page has two six-sided dice', () => {
  const page = newDicePage();
  assert.deepEqual(page.dice.map((d) => d.sides), [6, 6]);
});

test('held dice are not rolled, and are the last to be taken away', () => {
  let page = addDie(newDicePage(), 'big', 20);
  page = toggleHold(page, 'big');
  const rolled = rollKit(page, () => 0);
  assert.deepEqual(rolled.dice.map((d) => d.value), [1, 1, 20]);
  assert.equal(diceTotal(rolled), 22);
  assert.deepEqual(removeDie(rolled).dice.map((d) => d.sides), [6, 20]);
});

test('a page holds only so many dice, and can be emptied', () => {
  let page = newDicePage();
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
