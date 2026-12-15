import assert from 'node:assert/strict';
import { test } from 'node:test';

import { packManifest, unpackManifest } from './deckFile.ts';
import { remapKit } from './kitFile.ts';
import type { SavedKit } from './kitFile';
import type { Deck, KitTool } from './types';

const deck: Deck = { id: 'd1', name: 'Monsters', backImage: null, cards: [{ id: 'c1', name: 'One', image: 'decks/d1/1.png' }], createdAt: 1, updatedAt: 1 };

const kit: SavedKit = {
  id: 'k1',
  name: 'Game night',
  deckIds: ['d1'],
  tools: [
    { id: 't1', kind: 'dice', grid: true, dice: [{ id: 'a', sides: 6, value: 3, angle: 10, selected: true, faces: ['tokens/x.png', null, null, null, null, null] }] },
    { id: 't2', kind: 'score', players: ['Ann', 'Bo'], rounds: [[4, -2]] },
    { id: 't3', kind: 'timer', seconds: 90, endsAt: 123 },
    { id: 't4', kind: 'counters', counters: [{ id: 'n', name: 'Gold', value: 7 }] },
  ],
  order: ['t2', 'd1', 't1'],
  theme: 'felt',
  createdAt: 1,
  updatedAt: 1,
};

/** A kit written to a file and read back. */
function throughFile(decks: Deck[], kits: SavedKit[]) {
  const { file, pictures } = packManifest(decks, [], [], undefined, kits);
  return { pictures, read: unpackManifest(JSON.stringify(file), (name, ext) => ({ ext, name, bytes: () => new Uint8Array() })) };
}

test('a kit goes in a file with its decks, tools, order, theme and dice faces', () => {
  const { pictures, read } = throughFile([deck], [kit]);
  assert.ok(pictures.some((p) => p.path === 'tokens/x.png'));
  const [k] = read.kits;
  assert.equal(k.name, 'Game night');
  assert.equal(k.origin, 'k1');
  assert.equal(k.theme, 'felt');
  assert.deepEqual(k.decks, ['d1']);
  assert.deepEqual(k.order, ['t2', 'd1', 't1']);

  let n = 0;
  const made = remapKit(k, new Map([['d1', 'new-deck']]), () => `id${++n}`, (key) => `saved/${key}`);
  assert.deepEqual(made.deckIds, ['new-deck']);
  const tools = made.tools as KitTool[];
  const dice = tools[0] as Extract<KitTool, { kind: 'dice' }>;
  assert.equal(dice.grid, true);
  assert.equal(dice.dice[0].value, 3);
  assert.equal(dice.dice[0].selected, undefined);
  assert.match(dice.dice[0].faces![0]!, /^saved\//);
  assert.deepEqual((tools[1] as Extract<KitTool, { kind: 'score' }>).rounds, [[4, -2]]);
  assert.deepEqual(tools[2], { id: tools[2].id, kind: 'timer', seconds: 90 });
  assert.equal((tools[3] as Extract<KitTool, { kind: 'counters' }>).counters[0].value, 7);
  // The pages keep their order, under their new ids.
  assert.deepEqual(made.order, [tools[1].id, 'new-deck', tools[0].id]);
});

test("a backup's kit groups come back with their kits", () => {
  const second = { ...kit, id: 'k2', name: 'Solo', deckIds: [] };
  const groups = [{ name: 'Weekly', collapsed: true, tables: [1], before: 0 }];
  const { file } = packManifest([deck], [], [], undefined, [kit, second], groups);
  const read = unpackManifest(JSON.stringify(file), (name, ext) => ({ ext, name, bytes: () => new Uint8Array() }));
  assert.deepEqual(read.kitGroups, groups);
  // A group pointing at kits that aren't there is left out.
  const broken = { ...file, kitGroups: [{ name: 'Gone', tables: [7] }] };
  assert.deepEqual(unpackManifest(JSON.stringify(broken), (name, ext) => ({ ext, name, bytes: () => new Uint8Array() })).kitGroups, []);
});

test('a kit of tools alone makes a file that opens', () => {
  const { read } = throughFile([], [{ ...kit, deckIds: [], order: undefined }]);
  assert.equal(read.kits.length, 1);
  assert.deepEqual(read.kits[0].decks, []);
});

test('nonsense in a kit from a file is left out or kept in bounds', () => {
  const raw = {
    kind: 'shufflevale-decks',
    version: 2,
    decks: [],
    images: {},
    kits: [
      7,
      {
        name: 5,
        decks: ['nowhere'],
        tools: [
          { id: 'x', kind: 'spinner' },
          { id: 'x', kind: 'dice', dice: [{ sides: 7 }, { sides: 20, value: 999, faces: ['i9'] }] },
          { id: 'x', kind: 'coin', value: 40 },
        ],
        order: ['nowhere', 'x'],
      },
    ],
  };
  const read = unpackManifest(JSON.stringify(raw), () => {
    throw new Error('no pictures');
  });
  assert.equal(read.kits.length, 1);
  const [k] = read.kits;
  assert.equal(k.name, 'Imported kit');
  assert.deepEqual(k.decks, []);
  assert.equal(k.tools!.length, 2);
  const dice = k.tools![0] as Extract<KitTool, { kind: 'dice' }>;
  assert.equal(dice.dice.length, 1);
  assert.equal(dice.dice[0].value, 20);
  assert.equal(dice.dice[0].faces, undefined);
  assert.equal((k.tools![1] as Extract<KitTool, { kind: 'coin' }>).value, 1);
  assert.notEqual(k.tools![0].id, k.tools![1].id);
});
