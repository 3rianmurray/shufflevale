import assert from 'node:assert/strict';
import { test } from 'node:test';

import { chatChange, chatIn } from './chat.ts';
import { diff } from './sync.ts';
import type { Items } from './sync.ts';

const message = (seat: number, text: string, at: number) => ({ seat, text, at });

test('messages come oldest first, and nothing else is taken for one', () => {
  const items: Items = { so: [], 'c:b': message(1, 'second', 2), 'c:a': message(0, 'first', 1), 'c:bad': { text: 5 } };
  assert.deepEqual(chatIn(items).map((m) => m.text), ['first', 'second']);
});

test('sending adds one, and lets go of the oldest past fifty', () => {
  const items: Items = Object.fromEntries(Array.from({ length: 50 }, (_, i) => [`c:${i}`, message(0, `${i}`, i)]));
  const change = chatChange(items, 'new', 1, '  hi  ', 100)!;
  const sent = diff(change.base, change.next);
  assert.deepEqual(sent, [
    { key: 'c:0', value: null },
    { key: 'c:new', value: message(1, 'hi', 100) },
  ]);
});

test('nothing is sent for an empty message', () => {
  assert.equal(chatChange({}, 'x', 0, '   ', 1), null);
});
