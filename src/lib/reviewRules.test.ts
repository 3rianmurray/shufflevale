import assert from 'node:assert/strict';
import { test } from 'node:test';

import { asked, dayOf, MAX_ASKS, shouldAsk, withDayUsed } from './reviewRules.ts';

const DAY = 24 * 60 * 60 * 1000;
const start = new Date(2026, 9, 20, 12).getTime();
/** The state after using the app on `n` different days. */
const usedOn = (n: number) => Array.from({ length: n }, (_, i) => start + i * DAY).reduce((s, t) => withDayUsed(s, t), {});

test('each day of use counts once, however many times the app opens', () => {
  const s = withDayUsed(withDayUsed(withDayUsed({}, start), start + 1000), start + DAY);
  assert.deepEqual(s.daysUsed, [dayOf(start), dayOf(start + DAY)]);
});
test('not asked before a few days of use and a real deck', () => {
  assert.equal(shouldAsk(usedOn(2), 20, start), false);
  assert.equal(shouldAsk(usedOn(3), 4, start), false);
  assert.equal(shouldAsk(usedOn(3), 5, start), true);
});
test('then asked rarely: two months apart, a few times at most', () => {
  let s = asked(usedOn(5), start);
  assert.equal(shouldAsk(s, 30, start + 30 * DAY), false);
  assert.equal(shouldAsk(s, 30, start + 61 * DAY), true);
  for (let i = 1; i < MAX_ASKS; i++) s = asked(s, start + i * 100 * DAY);
  assert.equal(shouldAsk(s, 30, start + 1000 * DAY), false);
});
