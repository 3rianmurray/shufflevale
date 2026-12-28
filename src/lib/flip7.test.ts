import assert from 'node:assert/strict';
import { test } from 'node:test';

import { addSeat, cardsLeft, cpuTurn, f7Card, handOf, isFlip7Deck, newRound, pickFlip3, pickFreeze, pickSecond, playersOf, roundOver, roundScore, seatsOf, setSeat, wantsHit } from './flip7.ts';
import type { F7Card, F7Game, F7Hand, F7Player } from './flip7.ts';
import { newSandbox, scoreColumns } from './sandbox.ts';
import type { SandboxTable } from './sandbox.ts';

/** A game whose cards are named by their ids. */
const game: F7Game = { decks: new Set(['f7']), nameOf: (c) => c.cardId, size: () => ({ w: 100, h: 140 }), random: () => 0.5 };
let n = 0;
const card = (name: string, faceUp = false) => ({ iid: `i${n++}`, deckId: 'f7', cardId: name, faceUp });
/** A table with a draw pile: the last named is on top. */
const withPile = (...names: string[]): SandboxTable => ({
  ...newSandbox('t', 'Flip 7', 0),
  stacks: [{ id: 'pile', x: 1800, y: 300, angle: 0, cards: names.map((x) => card(x)) }],
});
const seat = (t: SandboxTable, cpu: boolean, id: string) => addSeat(t, game, cpu, id, 'pad')!;
const hand = (nums: number[], more: Partial<F7Hand> = {}): F7Hand => ({ nums, plus: [], x2: false, second: 0, freeze: false, flip3: [], ...more });
const player = (id: string, h: F7Hand, total = 0, active = true): F7Player => ({ id, name: id, cpu: true, hand: h, score: roundScore(h), total, active });
const nums = (...ns: number[]): F7Card[] => ns.map((x) => ({ t: 'num', n: x }));
/** A full deck's numbers: one 0, one 1, two 2s, up to twelve 12s. */
const fullNumbers = (): F7Card[] => Array.from({ length: 13 }, (_, k) => nums(...Array.from({ length: Math.max(1, k) }, () => k))).flat();

test('a Flip 7 deck is told by its name, and its cards by theirs', () => {
  assert.ok(isFlip7Deck('My Flip 7 deck'));
  assert.ok(isFlip7Deck('flip seven'));
  assert.ok(!isFlip7Deck('Uno'));
  assert.deepEqual(f7Card('7'), { t: 'num', n: 7 });
  assert.deepEqual(f7Card('Twelve'), { t: 'num', n: 12 });
  assert.deepEqual(f7Card('+10'), { t: 'plus', n: 10 });
  assert.deepEqual(f7Card('x2'), { t: 'x2' });
  assert.deepEqual(f7Card('×2'), { t: 'x2' });
  assert.deepEqual(f7Card('Freeze'), { t: 'freeze' });
  assert.deepEqual(f7Card('Flip Three'), { t: 'flip3' });
  assert.deepEqual(f7Card('Flip 3'), { t: 'flip3' });
  assert.deepEqual(f7Card('Second Chance'), { t: 'second' });
  assert.equal(f7Card('Rules'), null);
});

test('points: numbers doubled by the x2, then the +s, then 15 for seven numbers; a number twice, none', () => {
  assert.equal(roundScore(hand([3, 5], { plus: [4], x2: true })), 20);
  assert.equal(roundScore(hand([0, 1, 2, 3, 4, 5, 6])), 21 + 15);
  assert.equal(roundScore(hand([5, 5])), 0);
  const h = handOf([{ iid: 'a', card: { t: 'flip3' } }, { iid: 'b', card: { t: 'second' } }, { iid: 'c', card: { t: 'num', n: 9 } }]);
  assert.deepEqual([h.flip3, h.second, h.nums], [['a'], 1, [9]]);
});

test('a computer draws with little at risk, stays with a lot, and stays once it has won', () => {
  const left = fullNumbers();
  assert.equal(wantsHit(player('me', hand([3, 5])), [], left), true);
  assert.equal(wantsHit(player('me', hand([12, 11, 10, 9, 8])), [], left), false);
  // A Second Chance makes a bust only cost it.
  assert.equal(wantsHit(player('me', hand([12, 11, 10], { second: 1 })), [], left), true);
  // This round's points take it past 200, ahead of everyone: it stays.
  assert.equal(wantsHit(player('me', hand([2]), 199), [player('them', hand([]), 150)], left), false);
  // Nothing held yet: always a card.
  assert.equal(wantsHit(player('me', hand([])), [], left), true);
});

test('a Freeze goes to the one it costs most, or to itself when no one else is in', () => {
  const left = fullNumbers();
  const me = player('me', hand([12, 11, 10, 9]));
  const rich = player('rich', hand([12, 10, 8]));
  const poor = player('poor', hand([1]));
  assert.equal(pickFreeze(me, [rich, poor], left), 'poor');
  assert.equal(pickFreeze(me, [player('out', hand([2]), 0, false)], left), 'me');
  // With plenty and about to stay, and no one worth freezing, it keeps its own points.
  assert.equal(pickFreeze(me, [rich], left), 'me');
});

test('a Flip Three goes to the one likeliest to lose most; a spare Second Chance to the one least likely to win', () => {
  const left = fullNumbers();
  const me = player('me', hand([1]));
  const risky = player('risky', hand([12, 11, 10, 9, 8]));
  const safe = player('safe', hand([1]));
  assert.equal(pickFlip3(me, [risky, safe], left), 'risky');
  assert.equal(pickSecond([player('ahead', hand([]), 150), player('behind', hand([]), 20), player('has', hand([], { second: 1 }), 0)]), 'behind');
  assert.equal(pickSecond([player('has', hand([], { second: 1 }))]), null);
});

test('seats: computers up to three, each a zone with a column on a score pad made for it', () => {
  let t = withPile('1', '2');
  t = seat(t, true, 'c1');
  t = seat(t, true, 'c2');
  t = seat(t, false, 'p1');
  t = seat(t, true, 'c3');
  assert.equal(addSeat(t, game, true, 'c4', 'pad'), null);
  assert.deepEqual(seatsOf(t).map((s) => s.label), ['Computer 1', 'Computer 2', 'Player 1', 'Computer 3']);
  assert.deepEqual(t.pieces!.find((p) => p.kind === 'score')!.names, ['Computer 1', 'Computer 2', 'Player 1', 'Computer 3']);
  // Each below the last, none on another.
  const ys = seatsOf(t).map((s) => s.y);
  assert.deepEqual(ys, [...ys].sort((a, b) => a - b));
});

test('a computer turn: it draws into its zone, and stays when it would rather', () => {
  let t = seat(withPile('5', '3'), true, 'c1');
  const frames = cpuTurn(t, 'c1', game);
  assert.equal(frames.length, 1);
  assert.match(frames[0].say, /draws a 3/);
  t = frames[0].table;
  assert.deepEqual(playersOf(t, game)[0].hand.nums, [3]);
  assert.deepEqual(cardsLeft(t, game), [{ t: 'num', n: 5 }]);
  // High numbers in hand and a pile of the same left: it stays before it busts.
  t = seat(withPile('12', '11', '10', '9', '12', '11', '10', '9', '8'), true, 'c1');
  let say = '';
  for (let i = 0; i < 9 && !/stays|busts/.test(say); i++) {
    const last = cpuTurn(t, 'c1', game).at(-1)!;
    t = last.table;
    say = last.say;
  }
  assert.match(say, /stays with \d+/);
  assert.match(seatsOf(t)[0].label!, /^Computer 1 · Stayed \d+$/);
  assert.deepEqual(cpuTurn(t, 'c1', game), []);
});

test('a number twice busts; with a Second Chance both go to the discard pile instead', () => {
  // (Plenty else under them, so the second 4 is worth the risk.)
  const under = ['1', '2', '3', '5', '6', '7', '8', '9', '10'];
  let t = seat(withPile(...under, '4', '4'), true, 'c1');
  t = cpuTurn(t, 'c1', game).at(-1)!.table;
  const bust = cpuTurn(t, 'c1', game);
  assert.match(bust.at(-1)!.say, /busts/);
  assert.equal(playersOf(bust.at(-1)!.table, game)[0].active, false);
  t = seat(withPile(...under, '4', '4', 'Second Chance'), true, 'c1');
  t = cpuTurn(t, 'c1', game).at(-1)!.table;
  t = cpuTurn(t, 'c1', game).at(-1)!.table;
  const saved = cpuTurn(t, 'c1', game);
  assert.match(saved.at(-1)!.say, /uses Second Chance/);
  const after = playersOf(saved.at(-1)!.table, game)[0];
  assert.deepEqual([after.hand.nums, after.hand.second, after.active], [[4], 0, true]);
});

test('a Freeze turned up is given away (that player out); a Flip Three gives three cards, a Freeze among them settled first', () => {
  let t = seat(seat(withPile('Freeze'), true, 'c1'), true, 'c2');
  const frozen = cpuTurn(t, 'c1', game).at(-1)!;
  assert.match(frozen.say, /Computer 1 freezes Computer 2/);
  assert.deepEqual(playersOf(frozen.table, game).map((p) => p.active), [true, false]);
  // Computer 1 turns up a Flip Three, and gives it to itself (no one else is in): 2, then a Freeze (settled at once:
  // given to itself, so it's out), and the last card's never drawn.
  t = seat(withPile('9', 'Freeze', '2', 'Flip Three'), true, 'c1');
  const frames = cpuTurn(t, 'c1', game);
  const says = frames.map((f) => f.say);
  assert.deepEqual(says, ['Computer 1 draws Flip Three', 'Computer 1 flips three', 'Computer 1 draws a 2', 'Computer 1 draws Freeze', 'Computer 1 freezes itself']);
  assert.deepEqual(cardsLeft(frames.at(-1)!.table, game), [{ t: 'num', n: 9 }]);
  assert.equal(roundOver(frames.at(-1)!.table, game), true);
});

test('a Flip Three a person gives a computer is played on its next tap', () => {
  let t = seat(withPile('1', '2', '3'), true, 'c1');
  const zone = seatsOf(t)[0];
  t = { ...t, stacks: [...t.stacks, { id: 'given', x: zone.x, y: zone.y, angle: 0, cards: [card('Flip Three', true)] }] };
  const frames = cpuTurn(t, 'c1', game);
  assert.equal(frames.filter((f) => /draws/.test(f.say)).length, 3);
  assert.deepEqual(playersOf(frames.at(-1)!.table, game)[0].hand.nums, [3, 2, 1]);
});

test('a computer’s seat shows its points; a new round clears the seats and leaves the score pad to the players', () => {
  let t = seat(seat(withPile('12', '10'), true, 'c1'), false, 'p1');
  t = cpuTurn(t, 'c1', game).at(-1)!.table;
  assert.equal(seatsOf(t)[0].label, 'Computer 1 · 10');
  t = setSeat(t, 'p1', { out: 'stayed' });
  const pad = t.pieces!.find((p) => p.kind === 'score')!;
  t = { ...t, pieces: t.pieces!.map((p) => (p.id === pad.id ? { ...p, scores: [{ player: 0, points: 190 }] } : p)) };
  // The computer reads its 190 on the pad: 10 more this round wins, so it stays.
  const stay = cpuTurn(t, 'c1', game).at(-1)!;
  assert.match(stay.say, /stays with 10/);
  assert.equal(seatsOf(stay.table)[0].label, 'Computer 1 · Stayed 10');
  const table = newRound(stay.table, game);
  assert.deepEqual(scoreColumns(table.pieces!.find((p) => p.kind === 'score')!).map((c) => c.total), [190, 0]);
  assert.deepEqual(playersOf(table, game).map((p) => [p.hand.nums.length, p.active]), [[0, true], [0, true]]);
  assert.deepEqual(seatsOf(table).map((s) => s.label), ['Computer 1', 'Player 1']);
});
