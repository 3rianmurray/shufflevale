import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  addDie,
  addPlayer,
  addRound,
  clearSpot,
  diceGrid,
  diceTotal,
  MAX_KIT_DICE,
  movePage,
  newTool,
  pageOrder,
  parseTime,
  pauseTimer,
  removeSelected,
  rollKit,
  scatter,
  scoreTotals,
  setScore,
  setTimer,
  settleDice,
  startTimer,
  timeLeft,
  toggleSelect,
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

test('a new dice page has one six-sided die', () => {
  const page = newDicePage();
  assert.deepEqual(page.dice.map((d) => d.sides), [6]);
});

test('picked dice are the ones rolled, or removed; none picked rolls them all', () => {
  const page = addDie(newDicePage(), 'big', 20);
  assert.deepEqual(rollKit(page, () => 0).dice.map((d) => d.value), [1, 1]);
  const picked = toggleSelect(page, 'big');
  const rolled = rollKit(picked, () => 0);
  assert.deepEqual(rolled.dice.map((d) => d.value), [6, 1]);
  assert.equal(diceTotal(rolled), 7);
  assert.deepEqual(removeSelected(picked).dice.map((d) => d.sides), [6]);
  // One die named (double-tapped) is rolled alone, whatever's picked.
  assert.deepEqual(rollKit(picked, () => 0, page.dice[0].id).dice.map((d) => d.value), [1, 20]);
});

test('thrown dice come to rest inside the area, clear of each other', () => {
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const spots = scatter(8, [{ x: 180, y: 210 }], 360, 420, 60, random);
  assert.equal(spots.length, 8);
  for (const [i, a] of spots.entries()) {
    assert.ok(a.x >= 30 && a.x <= 330 && a.y >= 30 && a.y <= 390);
    for (const b of [...spots.slice(i + 1), { x: 180, y: 210 }]) assert.ok(Math.hypot(a.x - b.x, a.y - b.y) >= 60);
  }
});

test('a die let go over another comes to rest beside it, and one with room stays put', () => {
  const others = [{ x: 180, y: 210 }];
  assert.deepEqual(clearSpot({ x: 60, y: 60 }, others, 60, 360, 420), { x: 60, y: 60 });
  assert.deepEqual(clearSpot({ x: 190, y: 212 }, others, 60, 360, 420), { x: 244, y: 212 });
  // Off the page's edge, it's brought back on; with no room at all, there's nowhere.
  assert.deepEqual(clearSpot({ x: -50, y: 60 }, others, 60, 360, 420), { x: 36, y: 60 });
  assert.equal(clearSpot({ x: 40, y: 40 }, [{ x: 40, y: 40 }], 60, 80, 80), null);
});

test('rolled dice settle apart, however many there are', () => {
  let seed = 11;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (const [width, height] of [[360, 420], [390, 300], [800, 700]]) {
    for (let count = 2; count <= MAX_KIT_DICE; count++) {
      const margin = width > 600 ? 56 : 24;
      const { size } = diceGrid(count, width - margin * 2, height - margin * 2, width > 600 ? 180 : 120);
      for (let roll = 0; roll < 5; roll++) {
        let spots = null;
        for (let i = 0; i < 8 && !spots; i++) spots = settleDice(scatter(count, [], width, height, size, random), [], size, width, height);
        assert.ok(spots, `${count} dice on ${width} by ${height}`);
        for (const [i, a] of spots.entries()) {
          for (const b of spots.slice(i + 1)) assert.ok(Math.abs(a.x - b.x) >= size || Math.abs(a.y - b.y) >= size);
        }
        // Settled, they stay settled.
        assert.deepEqual(settleDice(spots, [], size, width, height), spots);
      }
    }
  }
});

test('a page holds only so many dice, and can be emptied', () => {
  let page = newDicePage();
  for (let i = 0; i < 40; i++) page = addDie(page, newId(), 6);
  assert.equal(page.dice.length, MAX_KIT_DICE);
  for (const d of page.dice) page = toggleSelect(page, d.id);
  assert.equal(removeSelected(page).dice.length, 0);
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
