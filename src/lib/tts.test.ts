/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { unpackBuilt } from './deckFile.ts';
import { cellRect, isTtsSave, looksLikeTts, pictureKey, standeeOf, ttsFile, ttsNotes, ttsPictures, ttsUrl } from './tts.ts';
import type { TtsSave } from './tts.ts';

const SHEET = { FaceURL: 'http://cloud-3.steamusercontent.com/ugc/1/A/', BackURL: 'http://example.com/back.jpg', NumWidth: 10, NumHeight: 7 };
const card = (id: number, x: number, z: number, more = {}) => ({
  Name: 'Card',
  CardID: id,
  CustomDeck: { [Math.floor(id / 100)]: SHEET },
  Transform: { posX: x, posY: 1, posZ: z, rotX: 0, rotY: 180, rotZ: 0, scaleX: 1.5, scaleZ: 1.5 },
  ...more,
});
const save: TtsSave = {
  SaveName: 'Test Game',
  Table: 'Table_Custom',
  TableURL: 'http://example.com/board.jpg',
  SnapPoints: [
    // Under the loose card (a little off), one in line with it, and two together (for a token).
    { Position: { x: -10.3, y: 1, z: -5.2 } },
    { Position: { x: -10, y: 1, z: -25 } },
    { Position: { x: 30, y: 1, z: 20 } },
    { Position: { x: 30.2, y: 1, z: 20 } },
  ],
  ObjectStates: [
    {
      Name: 'DeckCustom',
      Nickname: 'Monsters',
      DeckIDs: [300, 301, 302, 300],
      CustomDeck: { 3: SHEET },
      Transform: { posX: 10, posY: 1, posZ: 5, rotX: 0, rotY: 180, rotZ: 180, scaleX: 1.5, scaleZ: 1.5 },
      ContainedObjects: [card(300, 0, 0, { Nickname: 'Orc' }), card(301, 0, 0), card(302, 0, 0), card(300, 0, 0, { Nickname: 'Orc' })],
    },
    card(305, -10, -5, { Transform: { posX: -10, posY: 1, posZ: -5, rotY: 90, rotZ: 0, scaleX: 3, scaleZ: 3 } }),
    {
      Name: 'Die_6',
      ColorDiffuse: { r: 0.9, g: 0.1, b: 0.1 },
      RotationValues: [
        { Value: 1, Rotation: { x: 0, y: 0, z: 0 } },
        { Value: 2, Rotation: { x: 90, y: 0, z: 0 } },
      ],
      Transform: { posX: 0, posY: 1, posZ: 0, rotX: 88, rotY: 20, rotZ: 0, scaleX: 1, scaleZ: 1 },
    },
    {
      Name: 'Bag',
      Nickname: 'Red Player',
      ColorDiffuse: { r: 0.85, g: 0.1, b: 0.1 },
      Transform: { posX: 20, posY: 1, posZ: -10, scaleX: 1, scaleZ: 1 },
      ContainedObjects: [{ Name: 'Custom_Model', Nickname: 'Dweller', ColorDiffuse: { r: 1, g: 1, b: 1 } }, card(301, 0, 0)],
    },
    { Name: 'Custom_Token', Nickname: 'First', CustomImage: { ImageURL: 'http://example.com/token.png' }, Transform: { posX: 5, posY: 1, posZ: 5, rotY: 180, scaleX: 1, scaleZ: 1 } },
    { Name: 'Custom_PDF', Transform: { posX: 0, posY: 1, posZ: 0 } },
    { Name: 'ScriptingTrigger', Transform: { posX: 0, posY: 1, posZ: 0 } },
  ],
};
const allThere = () => ({ w: 5000, h: 4900 });

test('a TTS file is told apart from others', () => {
  assert.equal(isTtsSave(save), true);
  assert.equal(isTtsSave({ kind: 'shufflevale-decks' }), false);
  assert.equal(looksLikeTts('{\n  "SaveName": "x"'), true);
  assert.equal(looksLikeTts('{"kind":"shufflevale-decks"'), false);
});

test('Steam links go to its current address, and anything else over https', () => {
  assert.equal(ttsUrl('http://cloud-3.steamusercontent.com/ugc/1/A/'), 'https://images.steamusercontent.com/ugc/1/A/');
  assert.equal(ttsUrl('http://i.imgur.com/x.png'), 'https://i.imgur.com/x.png');
});

test('the pictures needed: the board, each card cell used, backs and art, each once', () => {
  const keys = ttsPictures(save).map(pictureKey);
  assert.equal(keys[0], 'u:https://example.com/board.jpg');
  assert.equal(new Set(keys).size, keys.length);
  assert.deepEqual(
    keys.filter((k) => k.startsWith('c:')).sort(),
    [300, 301, 302, 305].map((n) => `c:https://images.steamusercontent.com/ugc/1/A/#10x7#${n % 100}`),
  );
  assert.ok(keys.includes('u:https://example.com/token.png'));
});

test('a cell is cut from its place on the sheet', () => {
  assert.deepEqual(cellRect({ url: '', columns: 10, rows: 7, cell: 12 }, 5000, 4900), { originX: 1000, originY: 700, width: 500, height: 700 });
});

test('decks, a table laid out as it was, and what came differently', () => {
  const built = ttsFile(save, allThere);
  const found = unpackBuilt(built.file, (key) => ({ ext: 'jpg', data: key }));
  // The deck by its name, each card once (with copies), and the loose card in it too (same sheet).
  const [deck] = found.decks;
  assert.equal(deck.name, 'Monsters');
  assert.deepEqual(
    deck.cards.map((c) => [c.name, c.copies ?? 1]),
    [
      ['Orc', 2],
      ['Card 2', 2],
      ['Card 3', 1],
      ['Card 4', 1],
    ],
  );
  assert.deepEqual(deck.cardShape, { kind: 'standard' });
  const [table] = found.tables;
  assert.equal(table.name, 'Test Game');
  // The deck: face down, its top card (TTS's first) last; the loose card turned a quarter, face up, bigger.
  const deckStack = table.stacks.find((s) => s.cards.length === 4)!;
  assert.equal(deckStack.cards.every((c) => !c.faceUp), true);
  assert.equal(deckStack.angle, 0);
  const loose = table.stacks.find((s) => s.cards.length === 1)!;
  assert.equal(loose.angle, -90);
  assert.equal(loose.cards[0].faceUp, true);
  assert.ok((loose.cards[0].scale ?? 1) > 1.9);
  // Further right in TTS is further right here; further away is further up.
  assert.ok(deckStack.x > loose.x && deckStack.y < loose.y);
  const board = table.pieces![0];
  assert.equal(board.kind, 'art');
  assert.equal(board.locked, true);
  assert.equal(board.shadow, false);
  // Snap points as card spots, on the board: the card on one moved into its middle and the spot its size (lying
  // sideways, as it does); the one in line with it the same; one of the two together.
  const spots = table.pieces!.filter((p) => p.kind === 'spot');
  assert.equal(spots.length, 3);
  assert.deepEqual(table.pieces!.slice(1, 4).map((p) => p.kind), ['spot', 'spot', 'spot']);
  const [held, lined] = spots;
  assert.deepEqual([loose.x, loose.y], [held.x, held.y]);
  assert.equal(held.angle, -90);
  assert.ok(held.w! < held.h!);
  assert.equal(lined.angle, -90);
  assert.deepEqual([lined.w, lined.h], [held.w, held.h]);
  assert.ok(Math.abs(lined.x - held.x) < 15 && lined.y > held.y);
  const die = table.pieces!.find((p) => p.kind === 'die')!;
  assert.equal(die.value, 2);
  assert.equal(die.color, '#e24b4a');
  const bag = table.pieces!.find((p) => p.kind === 'bag')!;
  assert.equal(bag.label, 'Red Player');
  // A 3D model stands in as a playing piece, colored as its bag's name says.
  const figure = bag.items!.find((i) => i.piece)!.piece!;
  assert.equal(figure.kind, 'meeple');
  assert.equal(figure.color, '#e24b4a');
  assert.equal(bag.items!.filter((i) => i.card).length, 1);
  assert.deepEqual(ttsNotes(built.summary), ['1 3D figure is shown as a playing piece.', 'Left out: 1 PDF.']);
});

// A cardboard standee: its figure front and back (the picture's left three quarters), on a base 0.6 across.
const STANDEE_OBJ = `
v -0.6 0.05 0
v 0.6 0.05 0
v 0.6 1.4 0
v -0.6 1.4 0
v -0.3 0.05 -0.3
v 0.3 0.05 -0.3
v 0.3 0.05 0.3
v -0.3 0.05 0.3
vt 0 0
vt 0.75 0
vt 0.75 1
vt 0 1
vt 0.8 0.4
vt 1 0.4
vt 1 0.6
vt 0.8 0.6
f 1/1 2/2 3/3 4/4
f 4/4 3/3 2/2 1/1
f 8/8 7/7 6/6 5/5
`;

test('a 3D model that is a cardboard standee: its figure, and its base', () => {
  const s = standeeOf(STANDEE_OBJ)!;
  assert.deepEqual([s.x0, s.y0, s.x1, s.y1], [0, 0, 0.75, 1]);
  assert.ok(Math.abs(s.base - 0.6) < 1e-9);
  // A solid one (a cube) isn't.
  const cube = 'v 0 0 0\nv 1 0 0\nv 1 1 0\nv 0 1 0\nv 0 0 1\nv 1 0 1\nv 1 1 1\nv 0 1 1\nvt 0 0\nf 1/1 2/1 3/1 4/1\nf 5/1 8/1 7/1 6/1\nf 1/1 5/1 6/1 2/1\nf 4/1 3/1 7/1 8/1\nf 1/1 4/1 8/1 5/1\nf 2/1 6/1 7/1 3/1';
  assert.equal(standeeOf(cube), null);
});

test('a standee comes as a token with its picture standing on it, in its bag’s color', () => {
  const model = { Name: 'Custom_Model', Nickname: 'Dweller', CustomMesh: { MeshURL: 'http://example.com/m.obj', DiffuseURL: 'http://example.com/m.png' }, Transform: { posX: 0, posZ: 0, scaleX: 2 } };
  const withModel: TtsSave = { ...save, ObjectStates: [{ Name: 'Bag', Nickname: 'Blue Dwellers', Transform: { posX: 1, posZ: 1 }, ContainedObjects: [model] }] };
  const key = 'f:https://example.com/m.png#https://example.com/m.obj';
  assert.ok(ttsPictures(withModel).some((p) => pictureKey(p) === key));
  const built = ttsFile(withModel, (k) => (k === key ? { w: 400, h: 500, base: 0.6 } : allThere()));
  const bag = unpackBuilt(built.file, (k) => ({ ext: 'png', data: k })).tables[0].pieces!.find((p) => p.kind === 'bag')!;
  const figure = bag.items![0].piece!;
  assert.equal(figure.kind, 'token');
  assert.equal(figure.standing, true);
  assert.equal(figure.color, '#378add');
  assert.deepEqual(built.summary.figures, 1);
  // Its picture couldn't be cut (not a standee): a playing piece stands in.
  const plain = ttsFile(withModel, (k) => (k === key ? undefined : allThere()));
  assert.equal(unpackBuilt(plain.file, (k) => ({ ext: 'png', data: k })).tables[0].pieces!.find((p) => p.kind === 'bag')!.items![0].piece!.kind, 'meeple');
});

test('cards and art whose pictures could not be had are left out', () => {
  const built = ttsFile(save, (key) => (key.includes('token') || key.includes('#5') ? undefined : allThere()));
  const found = unpackBuilt(built.file, (key) => ({ ext: 'jpg', data: key }));
  assert.equal(found.decks[0].cards.length, 3);
  assert.equal(found.tables[0].pieces!.filter((p) => p.kind === 'art').length, 1);
  assert.match(ttsNotes(built.summary).join(' '), /picture that couldn’t be downloaded/);
});
