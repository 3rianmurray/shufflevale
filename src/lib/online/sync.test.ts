import assert from 'node:assert/strict';
import { test } from 'node:test';

import { newSandbox } from '../sandbox.ts';
import type { SandboxTable } from '../sandbox.ts';
import { diff, fromItems, isPicturePath, picturesIn, RoomSync, toItems } from './sync.ts';
import type { Change, Items, ServerItem, Transport } from './sync.ts';

const card = (iid: string) => ({ iid, deckId: 'd', cardId: `c${iid}`, faceUp: false });
const start = (): SandboxTable => ({
  ...newSandbox('t', 'Game', 0),
  stacks: [
    { id: 'a', x: 0, y: 0, angle: 0, cards: [card('1'), card('2'), card('3')] },
    { id: 'b', x: 9, y: 9, angle: 0, cards: [card('4')] },
  ],
});

/** A pretend server, as online.sql works. Values go through JSON, as they do over the network. */
class Server {
  rev = 0;
  items = new Map<string, ServerItem>();
  push(changes: Change[]): number | null {
    for (const c of changes) if (c.base !== undefined && c.base !== (this.items.get(c.key)?.rev ?? 0)) return null;
    this.rev += 1;
    for (const c of changes) this.items.set(c.key, { key: c.key, value: JSON.parse(JSON.stringify(c.value)), rev: this.rev });
    return this.rev;
  }
  pull(since: number) {
    return JSON.parse(JSON.stringify({ rev: this.rev, items: [...this.items.values()].filter((i) => i.rev > since) })) as { rev: number; items: ServerItem[] };
  }
}

// (Long enough for several sends in a row, even where a timer's no finer than 16ms.)
const settle = () => new Promise((r) => setTimeout(r, 120));

/** A phone: its table, moved on it, kept in step with the server. */
class Phone {
  table: SandboxTable;
  conflicts = 0;
  remotes = 0;
  fail = 0;
  sync: RoomSync;
  constructor(server: Server, table: SandboxTable) {
    this.table = table;
    const transport: Transport = {
      push: async (c) => {
        await new Promise((r) => setTimeout(r, 3));
        if (this.fail-- > 0) throw new Error('no signal');
        return server.push(c);
      },
      pull: async (since) => server.pull(since),
      beforePush: async () => {},
      beforeShow: async () => {},
    };
    this.sync = new RoomSync(
      transport,
      {
        onRemote: () => {
          this.remotes += 1;
          this.table = fromItems(this.table, this.sync.view());
        },
        onConflict: () => (this.conflicts += 1),
        onOnline: () => {},
      },
      5,
    );
  }
  move(fn: (t: SandboxTable) => SandboxTable, base = this.table): boolean {
    const next = fn(base);
    const ok = this.sync.edit(toItems(base), toItems(next));
    if (ok) this.table = fromItems(next, this.sync.view());
    return ok;
  }
}

const draw = (seat: number) => (t: SandboxTable): SandboxTable => {
  const a = t.stacks.find((s) => s.id === 'a')!;
  const top = a.cards[a.cards.length - 1];
  return {
    ...t,
    stacks: t.stacks.map((s) => (s === a ? { ...a, cards: a.cards.slice(0, -1) } : s)),
    hands: t.hands.map((h, i) => (i === seat ? [...h, top] : h)),
  };
};
const slide = (id: string, x: number) => (t: SandboxTable): SandboxTable => ({ ...t, stacks: t.stacks.map((s) => (s.id === id ? { ...s, x } : s)) });
const iids = (t: SandboxTable) => [...t.stacks.flatMap((s) => s.cards), ...t.hands.flat(), ...(t.trash ?? [])].map((c) => c.iid).sort();

async function game() {
  const server = new Server();
  server.push(Object.entries(toItems(start())).map(([key, value]) => ({ key, value })));
  const me = new Phone(server, newSandbox('mine', 'x', 0));
  const you = new Phone(server, newSandbox('yours', 'x', 0));
  await Promise.all([me.sync.pull(), you.sync.pull()]);
  return { server, me, you };
}

test('a table goes to items and back, keeping each phone’s own things', () => {
  const t = { ...start(), camera: { a: 1, b: 0, tx: 0, ty: 0 }, hideHands: true };
  const mine = { ...newSandbox('other', 'x', 0), camera: { a: 2, b: 0, tx: 5, ty: 5 } };
  const got = fromItems(mine, JSON.parse(JSON.stringify(toItems(t))) as Items);
  assert.deepEqual(got.stacks, t.stacks);
  assert.equal(got.name, 'Game');
  assert.equal(got.id, 'other');
  assert.equal(got.camera?.a, 2);
  assert.equal(got.hideHands, undefined);
});

test('only what a move changes is sent, whatever order its fields are in', () => {
  const t = start();
  assert.deepEqual(diff(toItems(t), toItems(slide('b', 50)(t))).map((c) => c.key), ['s:b']);
  assert.deepEqual(diff({ x: { p: 1, q: 2 } }, { x: { q: 2, p: 1, r: undefined } }), []);
});

test('a move on one phone shows on the other', async () => {
  const { me, you } = await game();
  assert.ok(me.move(slide('b', 500)));
  await settle();
  await you.sync.pull();
  assert.equal(you.table.stacks.find((s) => s.id === 'b')?.x, 500);
});

test('both can move different things at once', async () => {
  const { me, you } = await game();
  me.move(slide('b', 500));
  you.move(draw(1));
  await settle();
  await Promise.all([me.sync.pull(), you.sync.pull()]);
  for (const p of [me, you]) {
    assert.equal(p.table.stacks.find((s) => s.id === 'b')?.x, 500);
    assert.equal(p.table.hands[1].length, 1);
    assert.equal(p.conflicts, 0);
  }
});

test('both drawing the same card: one gets it, the other is turned down', async () => {
  const { me, you } = await game();
  me.move(draw(0));
  you.move(draw(1));
  await settle();
  await Promise.all([me.sync.pull(), you.sync.pull()]);
  assert.equal(me.conflicts + you.conflicts, 1);
  for (const p of [me, you]) {
    assert.deepEqual(iids(p.table), ['1', '2', '3', '4']);
    assert.equal(p.table.hands[0].length + p.table.hands[1].length, 1);
  }
});

test('several quick moves in a row all go through', async () => {
  const { me, you } = await game();
  me.move(draw(0));
  me.move(slide('a', 10));
  await new Promise((r) => setTimeout(r, 1));
  me.move(draw(0));
  me.move(slide('a', 20));
  await settle();
  await you.sync.pull();
  assert.equal(me.conflicts, 0);
  assert.equal(you.table.hands[0].length, 2);
  assert.equal(you.table.stacks.find((s) => s.id === 'a')?.x, 20);
});

test('a move from a table out of date (a menu left open) is refused, not undoing the other’s', async () => {
  const { me, you } = await game();
  const old = me.table;
  you.move(slide('b', 700));
  await settle();
  await me.sync.pull();
  assert.equal(me.move((t) => ({ ...t, stacks: t.stacks.map((s) => (s.id === 'b' ? { ...s, y: 1 } : s)) }), old), false);
  // But something else on it is fine, and leaves the other's move alone.
  assert.ok(me.move(slide('a', 33), old));
  assert.equal(me.table.stacks.find((s) => s.id === 'b')?.x, 700);
});

test('others’ moves wait while a card’s being carried', async () => {
  const { me, you } = await game();
  me.sync.pause(true);
  you.move(slide('b', 700));
  await settle();
  await me.sync.pull();
  assert.equal(me.table.stacks.find((s) => s.id === 'b')?.x, 9);
  // Putting down the very thing the other moved: turned down, so it's where they put it.
  me.move(slide('b', 100));
  me.sync.pause(false);
  await settle();
  assert.equal(me.conflicts, 1);
  assert.equal(me.table.stacks.find((s) => s.id === 'b')?.x, 700);
});

test('moves made with no signal go once it’s back', async () => {
  const { me, you } = await game();
  me.fail = 2;
  me.move(slide('b', 500));
  for (let i = 0; i < 6; i++) await settle();
  await you.sync.pull();
  assert.equal(you.table.stacks.find((s) => s.id === 'b')?.x, 500);
});

test('our own moves coming back aren’t taken for someone else’s', async () => {
  const { me } = await game();
  const before = me.remotes;
  me.move(slide('b', 500));
  await settle();
  await me.sync.pull();
  assert.equal(me.remotes, before);
});

test('many random moves by both: no card is ever lost or doubled, and both end up the same', async () => {
  const { me, you } = await game();
  let seed = 7;
  const rand = (n: number) => (seed = (seed * 16807) % 2147483647) % n;
  let made = 0;
  for (let i = 0; i < 300; i++) {
    const p = rand(2) ? me : you;
    const hand = rand(2);
    p.move((t) => {
      const from = t.stacks[rand(t.stacks.length || 1)];
      switch (rand(4)) {
        case 0:
          return from ? slide(from.id, rand(900))(t) : t;
        case 1: {
          if (!from) return t;
          const top = from.cards[from.cards.length - 1];
          const rest = { ...from, cards: from.cards.slice(0, -1) };
          return { ...t, stacks: t.stacks.flatMap((s) => (s !== from ? [s] : rest.cards.length ? [rest] : [])), hands: t.hands.map((h, k) => (k === hand ? [...h, top] : h)) };
        }
        case 2: {
          const [c, ...rest] = t.hands[hand];
          return c ? { ...t, hands: t.hands.map((h, k) => (k === hand ? rest : h)), stacks: [...t.stacks, { id: `n${made++}`, x: rand(900), y: 0, angle: 0, cards: [c] }] } : t;
        }
        default: {
          const onto = t.stacks[rand(t.stacks.length || 1)];
          return from && onto && from !== onto ? { ...t, stacks: t.stacks.flatMap((s) => (s === from ? [] : s === onto ? [{ ...s, cards: [...s.cards, ...from.cards] }] : [s])) } : t;
        }
      }
    });
    if (rand(3) === 0) await (rand(2) ? me : you).sync.pull();
    if (rand(5) === 0) await new Promise((r) => setTimeout(r, rand(8)));
  }
  await settle();
  await settle();
  await Promise.all([me.sync.pull(), you.sync.pull()]);
  assert.deepEqual(iids(me.table), ['1', '2', '3', '4']);
  assert.deepEqual(diff(toItems(me.table), toItems(you.table)), []);
});

test('four players all busy at once: no card is ever lost or doubled, and all end up the same', async () => {
  for (const first of [21, 1234]) {
    const server = new Server();
    const table: SandboxTable = { ...start(), stacks: ['a', 'b', 'c'].map((id, k) => ({ id, x: k, y: 0, angle: 0, cards: Array.from({ length: 10 }, (_, i) => card(`${id}${i}`)) })) };
    server.push(Object.entries(toItems(table)).map(([key, value]) => ({ key, value })));
    const phones = [0, 1, 2, 3].map((k) => new Phone(server, newSandbox(`p${k}`, 'x', 0)));
    await Promise.all(phones.map((p) => p.sync.pull()));
    let seed = first;
    const rand = (n: number) => (seed = (seed * 16807) % 2147483647) % n;
    let made = 0;
    for (let i = 0; i < 120; i++) {
      const seat = rand(4);
      phones[seat].move((t) => {
        const from = t.stacks[rand(t.stacks.length || 1)];
        const kind = rand(3);
        if (kind === 0) return from ? slide(from.id, rand(900))(t) : t;
        if (kind === 1 && from) {
          const top = from.cards[from.cards.length - 1];
          const rest = { ...from, cards: from.cards.slice(0, -1) };
          return { ...t, stacks: t.stacks.flatMap((x) => (x !== from ? [x] : rest.cards.length ? [rest] : [])), hands: t.hands.map((h, k) => (k === seat ? [...h, top] : h)) };
        }
        const [c, ...rest] = t.hands[seat];
        return c ? { ...t, hands: t.hands.map((h, k) => (k === seat ? rest : h)), stacks: [...t.stacks, { id: `n${made++}`, x: rand(900), y: 0, angle: 0, cards: [c] }] } : t;
      });
      if (rand(2)) void phones[rand(4)].sync.pull();
      if (rand(2)) await new Promise((r) => setTimeout(r, rand(6)));
      // (What's on the server never has one twice, even for a moment.)
      const real = iids(fromItems(table, Object.fromEntries([...server.items.values()].flatMap((it) => (it.value === null ? [] : [[it.key, it.value]])))));
      assert.deepEqual(real, iids(table));
    }
    for (let i = 0; i < 4; i++) await settle();
    await Promise.all(phones.map((p) => p.sync.pull()));
    for (const p of phones) {
      assert.deepEqual(iids(p.table), iids(table));
      assert.deepEqual(diff(toItems(p.table), toItems(phones[0].table)), []);
    }
  }
});

test('who moved goes with a move, but never by itself', async () => {
  const { server, me, you } = await game();
  const rev = server.rev;
  assert.ok(me.sync.edit(toItems(me.table), toItems(me.table), { by: 0 }));
  await settle();
  assert.equal(server.rev, rev);
  assert.ok(me.sync.edit(toItems(me.table), toItems(slide('b', 500)(me.table)), { by: 0 }));
  await settle();
  await you.sync.pull();
  assert.equal(you.sync.view().by, 0);
});

test('a turn ended reaches the others, and changes nothing on the table', async () => {
  const { me, you } = await game();
  const before = toItems(you.table);
  assert.ok(me.sync.edit({}, { turn: { seat: 0, n: 1 } }));
  await settle();
  await you.sync.pull();
  assert.deepEqual(you.sync.view().turn, { seat: 0, n: 1 });
  assert.deepEqual(diff(before, toItems(you.table)), []);
});

test('only saved pictures’ paths are taken for pictures', () => {
  assert.ok(isPicturePath('decks/abc123/x9.jpg'));
  for (const bad of ['decks/../settings.json', '../x.jpg', 'decks/a/../b.jpg', '/etc/x.png', 'decks/a/b']) assert.ok(!isPicturePath(bad), bad);
  assert.deepEqual([...picturesIn({ image: 'decks/a/b.png', faces: [null, 'decks/a/c.jpg'], label: 'hi' })], ['decks/a/b.png', 'decks/a/c.jpg']);
});
