import assert from 'node:assert/strict';
import { test } from 'node:test';

import { AIR_DROP, CRATE_SHAPE, KICKSTACK_CARDS, KICKSTACK_CRATES, KICKSTACK_PILES, kickstack } from './kickstack.ts';
import { fitSpots, newSandbox, pieceSizeOf, settleStacks, TABLE_H, TABLE_W, tableCardCount, UNITS_PER_MM } from './sandbox.ts';
import type { SandboxTable } from './sandbox';
import { cardSizeMm } from './types.ts';
import type { Deck } from './types';

const deckOf = (id: string, list: readonly { name: string; copies: number }[], more: Partial<Deck> = {}): Deck => ({
  id,
  name: id,
  backImage: null,
  cards: list.map((c, i) => ({ id: `${id}${i}`, name: c.name, image: '', copies: c.copies })),
  createdAt: 0,
  updatedAt: 0,
  ...more,
});
const crates = deckOf('crates', KICKSTACK_CRATES, { cardShape: CRATE_SHAPE });
const cards = deckOf('cards', KICKSTACK_CARDS);
const size = (id: string) => {
  const mm = cardSizeMm(id === 'crates' ? crates : cards);
  return { w: mm.w * UNITS_PER_MM, h: mm.h * UNITS_PER_MM };
};
/** A repeatable random, different for each seed. */
const seeded = (seed: number) => () => {
  seed = (seed * 1103515245 + 12345) % 2147483648;
  return seed / 2147483648;
};
const laid = (seed = 1): SandboxTable => {
  let n = 0;
  return kickstack(newSandbox('t', 'Kickstack', 0), crates, cards, () => `id${n++}`, seeded(seed), { image: 'tokens/ref.jpg', w: 1100, h: 1700 });
};
const named = (t: SandboxTable, label: string) => t.pieces!.filter((p) => p.label === label);
const nameOf = (c: { deckId: string; cardId: string }) => (c.deckId === 'crates' ? crates : cards).cards.find((x) => x.id === c.cardId)!.name;
const at = (t: SandboxTable, p: { x: number; y: number }) => t.stacks.find((s) => Math.hypot(s.x - p.x, s.y - p.y) < 1);

test('kickstack: 60 crates and 46 cards, each on the table once', () => {
  assert.equal(KICKSTACK_CRATES.reduce((n, c) => n + c.copies, 0), 60);
  assert.equal(KICKSTACK_CARDS.reduce((n, c) => n + c.copies, 0), 46);
  const t = laid();
  assert.equal(tableCardCount(t), 106);
  const all = t.stacks.flatMap((s) => s.cards.map((c) => c.iid));
  assert.equal(new Set(all).size, 106);
  const ids = [...t.stacks, ...t.pieces!].map((x) => x.id);
  assert.equal(new Set(ids).size, ids.length);
});

test('kickstack: each pile is face down in its own spot, with the right cards', () => {
  const t = laid();
  const counts = KICKSTACK_PILES.map((name) => {
    const pile = at(t, named(t, name)[0])!;
    assert.ok(pile.cards.every((c) => !c.faceUp));
    for (const c of pile.cards) assert.equal(KICKSTACK_CARDS.map((k): { name: string; pile?: string } => k).find((k) => k.name === nameOf(c))!.pile, name);
    return pile.cards.length;
  });
  assert.deepEqual(counts, [12, 9, 7, 7, 4, 3]);
});

test('kickstack: every crew starts with its Rookie face up and a pad at 6', () => {
  const t = laid();
  for (const crew of ['Teal', 'Orange', 'Pink', 'Lime']) {
    const zone = named(t, `${crew} scrappers`)[0];
    const { w, h } = pieceSizeOf(zone);
    const here = t.stacks.filter((s) => Math.abs(s.x - zone.x) < w / 2 && Math.abs(s.y - zone.y) < h / 2);
    assert.deepEqual(here.map((s) => s.cards.map(nameOf)), [[`${crew} Rookie`]]);
    assert.ok(here[0].cards[0].faceUp);
  }
  assert.deepEqual(named(t, 'Pad health').map((p) => p.value), [6, 6, 6, 6]);
  assert.equal(named(t, 'Pad').length, 16);
});

test('kickstack: the Drop Zone has six crates, or two more for each Air Drop turned up', () => {
  const seen = new Set<number>();
  for (let seed = 1; seed <= 400; seed++) {
    const t = laid(seed);
    const y = named(t, 'Drop Zone')[0].y;
    const dealt = t.stacks.filter((s) => s.y === y && s.cards.length === 1 && s.cards[0].faceUp && nameOf(s.cards[0]) !== AIR_DROP);
    const used = at(t, named(t, 'Used crates')[0])?.cards ?? [];
    assert.ok(used.every((c) => nameOf(c) === AIR_DROP));
    assert.equal(dealt.length, 6 + 2 * used.length);
    assert.equal(tableCardCount(t), 106);
    seen.add(used.length);
  }
  assert.ok(seen.has(0) && seen.has(1));
});

test('kickstack: everything lies where the table would settle it, on the table, and no marked-out place overlaps another', () => {
  for (const seed of [1, 2, 3]) {
    const t = laid(seed);
    assert.deepEqual(settleStacks(t, t.stacks.map((s) => s.id), size).stacks, t.stacks);
    assert.deepEqual(fitSpots(t, size).pieces, t.pieces);
  }
  const t = laid();
  const boxes = t.pieces!
    .filter((p) => !(p.kind === 'zone' && !p.grid))
    .map((p) => ({ p, ...pieceSizeOf(p) }));
  for (const { p, w, h } of boxes) {
    assert.ok(p.x - w / 2 >= 0 && p.x + w / 2 <= TABLE_W && p.y - h / 2 >= 0 && p.y + h / 2 <= TABLE_H, `${p.kind} ${p.label} is off the table`);
  }
  boxes.forEach((a, i) =>
    boxes.slice(i + 1).forEach((b) => {
      const apart = Math.abs(a.p.x - b.p.x) >= (a.w + b.w) / 2 - 0.5 || Math.abs(a.p.y - b.p.y) >= (a.h + b.h) / 2 - 0.5;
      assert.ok(apart, `${a.p.kind} ${a.p.label} overlaps ${b.p.kind} ${b.p.label}`);
    }),
  );
});

test('kickstack: a crate let go on a pad square settles there, and its bags never run out', () => {
  const t = laid();
  const square = named(t, 'Pad')[0];
  const y = named(t, 'Drop Zone')[0].y;
  const crate = t.stacks.find((s) => s.y === y && s.cards[0].faceUp)!;
  const moved = settleStacks({ ...t, stacks: t.stacks.map((s) => (s.id === crate.id ? { ...s, x: square.x + 20, y: square.y - 15 } : s)) }, [crate.id], size);
  const now = moved.stacks.find((s) => s.id === crate.id)!;
  assert.deepEqual([now.x, now.y], [square.x, square.y]);
  assert.equal(t.pieces!.filter((p) => p.kind === 'bag' && p.supply).length, 2);
});
