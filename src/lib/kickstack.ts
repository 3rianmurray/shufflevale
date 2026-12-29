// Kickstack, the Online app's example game: a crate-stacking brawl for two to four, laid out ready to play. What its
// two decks hold, and how its table's set up. Pure logic (no React, no phone), as sandbox.ts is, so it can be tested;
// its pictures are in kickstackArt.ts.
import { CARD_W, newPiece, PIECE_COLORS, putInBag, shuffled, TABLE_H, TABLE_W } from './sandbox.ts';
import type { PieceKind, SandboxCard, SandboxStack, SandboxTable, TablePiece } from './sandbox';
import type { CardShape, Deck } from './types';

/** The crates' size: 1.75 in square, so four of them and a scrapper's card sit side by side in a crew's place. */
export const CRATE_SHAPE: CardShape = { kind: 'custom', width: 1.75, height: 1.75, unit: 'in' };

export const AIR_DROP = 'Air Drop';
/** The crates (a deck of their own, being square), and how many of each: 60 in all. `art` is its picture's name. */
export const KICKSTACK_CRATES = [
  { name: 'Red Crate', art: 'crate-red', copies: 44 },
  { name: 'Super Crate', art: 'crate-super', copies: 8 },
  { name: 'Mega Crate', art: 'crate-mega', copies: 3 },
  { name: 'Booby-Trap Crate', art: 'crate-trap', copies: 3 },
  { name: AIR_DROP, art: 'crate-air-drop', copies: 2 },
] as const;

/** The face-down piles the other cards are sorted into, in the order they lie (each with its own back). */
export const KICKSTACK_PILES = ['Recruits', 'Light', 'Blast', 'Heavy', 'Vehicle', 'Mega'] as const;
export type KickstackPile = (typeof KICKSTACK_PILES)[number];

/** The scrappers and gear: 46 cards. One with no pile is a crew's Rookie, who starts in its crew's place. */
export const KICKSTACK_CARDS = [
  { name: 'Teal Rookie', art: 'rookie-teal', copies: 1 },
  { name: 'Orange Rookie', art: 'rookie-orange', copies: 1 },
  { name: 'Pink Rookie', art: 'rookie-pink', copies: 1 },
  { name: 'Lime Rookie', art: 'rookie-lime', copies: 1 },
  { name: 'Hauler', art: 'hauler', copies: 2, pile: 'Recruits' },
  { name: 'Bruiser', art: 'bruiser', copies: 2, pile: 'Recruits' },
  { name: 'Medic', art: 'medic', copies: 2, pile: 'Recruits' },
  { name: 'Sneak', art: 'sneak', copies: 2, pile: 'Recruits' },
  { name: 'Sharpshot', art: 'sharpshot', copies: 2, pile: 'Recruits' },
  { name: 'Wrecker', art: 'wrecker', copies: 2, pile: 'Recruits' },
  { name: 'Popgun', art: 'popgun', copies: 4, pile: 'Light' },
  { name: 'Plunger Launcher', art: 'plunger-launcher', copies: 3, pile: 'Light' },
  { name: 'Soda Sprayer', art: 'soda-sprayer', copies: 2, pile: 'Light' },
  { name: 'Fizz Bomb', art: 'fizz-bomb', copies: 3, pile: 'Blast' },
  { name: 'Glue Bomb', art: 'glue-bomb', copies: 2, pile: 'Blast' },
  { name: 'Cluster Clucker', art: 'cluster-clucker', copies: 2, pile: 'Blast' },
  { name: 'Couch Cannon', art: 'couch-cannon', copies: 3, pile: 'Heavy' },
  { name: 'Leaf Blaster', art: 'leaf-blaster', copies: 2, pile: 'Heavy' },
  { name: 'Garbage Launcher', art: 'garbage-launcher', copies: 2, pile: 'Heavy' },
  { name: 'Dumpster Tank', art: 'dumpster-tank', copies: 2, pile: 'Vehicle' },
  { name: 'Turbo Trolley', art: 'turbo-trolley', copies: 1, pile: 'Vehicle' },
  { name: 'Sky Tub', art: 'sky-tub', copies: 1, pile: 'Vehicle' },
  { name: 'The Big Cheese', art: 'the-big-cheese', copies: 1, pile: 'Mega' },
  { name: 'Disco Ball of Doom', art: 'disco-ball-of-doom', copies: 1, pile: 'Mega' },
  { name: 'Giant Magnet', art: 'giant-magnet', copies: 1, pile: 'Mega' },
] as const satisfies readonly { name: string; art: string; copies: number; pile?: KickstackPile }[];

/** The quick reference's picture, saved (its path), with its size in pixels. */
export interface KickstackReference {
  image: string;
  w: number;
  h: number;
}

/** How many crates the Drop Zone's filled to, and how many it has room for (six, and both Air Drops' extras). */
const DROP_ZONE = 6;
const DROP_ZONE_ROOM = 10;
/** A pad's health to start with. */
const PAD_HEALTH = 6;

/** A crate's side and a card's height on the table, the room a card spot leaves round its card, and a zone's between cards. */
const CRATE = Math.round((1.75 * 25.4 * CARD_W) / 63.5);
const CARD_H = Math.round((CARD_W * 88.9) / 63.5);
const ROOM = 8;
const GAP = 12;
/** Room for a zone's or spot's name, over it. */
const NAME = 26;
/** A zone's size, to line up this many cards (each `w` by `h`) in a row. */
const rowOf = (n: number, w: number, h: number) => ({ w: n * (w + GAP) + GAP, h: h + 2 * GAP });

const CREW_ROW = rowOf(4, CARD_W, CARD_H);
const CARRY_ROW = rowOf(5, CRATE, CRATE);
const PAD_STEP = CRATE + 2 * ROOM + 4;
/** A crew's place: how wide its pad's column is, and all of it with a border round. */
const PAD_COLUMN = 2 * PAD_STEP + 20;
const BORDER = 14;
const PLACE = {
  w: PAD_COLUMN + CREW_ROW.w + 2 * BORDER,
  h: 3 * NAME + 2 * CREW_ROW.h + CARRY_ROW.h + 2 * BORDER,
};
/** The crews, and where each one's place is: opposite corners are teal and pink, orange and lime. */
const CREWS = [
  { name: 'Orange', color: PIECE_COLORS.Orange, right: 0, down: 0 },
  { name: 'Pink', color: PIECE_COLORS.Pink, right: 1, down: 0 },
  { name: 'Teal', color: PIECE_COLORS.Teal, right: 0, down: 1 },
  { name: 'Lime', color: PIECE_COLORS.Green, right: 1, down: 1 },
] as const;
const BETWEEN = 36;
/** The two rows in the middle: the crates', and the scrappers' and gear's. */
const CRATES_ROW_H = NAME + CRATE + 2 * GAP;
const CARDS_ROW_H = NAME + CARD_H + 2 * GAP;
const MIDDLE_H = CRATES_ROW_H + CARDS_ROW_H;
const WIDTH = 2 * PLACE.w + BETWEEN;
const TITLE_H = 70;
const HEIGHT = TITLE_H + 2 * PLACE.h + MIDDLE_H + 2 * BETWEEN;
/** How tall the quick reference is drawn, under it all. */
const REFERENCE_H = 760;

/**
 * Kickstack, set up as its rules say: four crews' places (each a two by two pad with 6 health, and rows for its
 * scrappers, their gear and the crates they carry, its Rookie in the first), and between them the crates, six of
 * them dealt face up into the Drop Zone, and the scrappers' and gear's piles, shuffled face down. Endless bags of
 * cubes keep track of damage and Super gear. With fewer than four, the spare places are left alone. Its marked-out
 * places are locked, so a drag on one moves the table. Cards are found by their names, and as many of each as its
 * deck says, so changing a deck and resetting the table tries the change.
 */
export function kickstack(
  t: SandboxTable,
  crates: Deck,
  cards: Deck,
  ids: () => string,
  random: () => number = Math.random,
  reference?: KickstackReference,
): SandboxTable {
  const left = Math.round((TABLE_W - WIDTH) / 2);
  const top = Math.round((TABLE_H - HEIGHT - (reference ? BETWEEN + REFERENCE_H : 0)) / 2);
  const middle = left + WIDTH / 2;
  const pieces: TablePiece[] = [];
  const stacks: SandboxStack[] = [];
  const add = (kind: PieceKind, x: number, y: number, more: Partial<TablePiece> = {}) => {
    const piece = { ...newPiece(kind, ids(), { x, y }), ...more };
    pieces.push(piece);
    return piece;
  };
  /** A zone, or a card spot for a card this big, by its top left corner; locked. */
  const zone = (label: string, x: number, y: number, size: { w: number; h: number }, more: Partial<TablePiece> = {}) =>
    add('zone', x + size.w / 2, y + size.h / 2, { label, ...size, locked: true, ...more });
  const spot = (label: string, x: number, y: number, card: { w: number; h: number }, more: Partial<TablePiece> = {}) =>
    add('spot', x + card.w / 2 + ROOM, y + card.h / 2 + ROOM, { label, w: card.w + 2 * ROOM, h: card.h + 2 * ROOM, locked: true, ...more });
  const lay = (at: { x: number; y: number }, pile: SandboxCard[]) => {
    if (pile.length) stacks.push({ id: ids(), x: Math.round(at.x), y: Math.round(at.y), angle: 0, cards: pile });
  };
  /** Every copy of a deck's cards (those `which` picks), face down. */
  const copies = (deck: Deck, which: (name: string) => boolean = () => true): SandboxCard[] =>
    deck.cards.filter((c) => which(c.name)).flatMap((c) => Array.from({ length: c.copies ?? 1 }, () => ({ iid: ids(), deckId: deck.id, cardId: c.id, faceUp: false })));
  const crate = { w: CRATE, h: CRATE };
  const card = { w: CARD_W, h: CARD_H };

  add('text', middle, top + 26, { label: 'Kickstack', scale: 1.6 });

  // The crews' places.
  const upper = top + TITLE_H;
  const lower = upper + PLACE.h + MIDDLE_H + 2 * BETWEEN;
  for (const crew of CREWS) {
    const px = left + crew.right * (PLACE.w + BETWEEN);
    const py = crew.down ? lower : upper;
    zone(`${crew.name} crew`, px, py, PLACE, { look: 'filled', color: crew.color, opacity: 0.35, hideLabel: true, grid: false });
    const x = px + BORDER;
    const y = py + BORDER + NAME;
    // Its pad: a card spot for each square, which holds a crate, or two one on the other.
    zone(`${crew.name} pad`, x, y, { w: 2 * PAD_STEP + 4, h: 2 * PAD_STEP + 4 }, { color: crew.color, grid: false });
    for (const [col, row] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
      spot('Pad', x + 4 + col * PAD_STEP, y + 4 + row * PAD_STEP, crate, { color: crew.color, hideLabel: true });
    }
    const padMiddle = x + PAD_STEP + 2;
    add('counter', padMiddle, y + 2 * PAD_STEP + 48, { label: 'Pad health', value: PAD_HEALTH });
    spot('Mega Crate', padMiddle - CRATE / 2 - ROOM, y + 2 * PAD_STEP + 48 + 30 + NAME * 2, crate, { color: PIECE_COLORS.Gold });
    // Its scrappers, each one's gear under it, and what they're carrying under that.
    const rx = x + PAD_COLUMN;
    const scrappers = zone(`${crew.name} scrappers`, rx, y, CREW_ROW, { color: crew.color });
    zone('Gear', rx, y + CREW_ROW.h + NAME, CREW_ROW, { color: crew.color });
    zone('Carrying', rx, y + 2 * (CREW_ROW.h + NAME), { w: CREW_ROW.w, h: CARRY_ROW.h }, { color: crew.color });
    const first = scrappers.x - 1.5 * (CARD_W + GAP);
    lay({ x: first, y: scrappers.y }, copies(cards, (name) => name === `${crew.name} Rookie`).map((c) => ({ ...c, faceUp: true })));
  }

  // The crates: the pile, the Drop Zone and the used ones, with the bags and the first player's marker beside them.
  const pile = shuffled(copies(crates), random);
  const airDrops = new Set(crates.cards.filter((c) => c.name === AIR_DROP).map((c) => c.id));
  const dealt: SandboxCard[] = [];
  const used: SandboxCard[] = [];
  // The next crate off the top (its last card). An Air Drop's put aside for two more, and another in its place.
  const deal = () => {
    const next = pile.pop();
    if (!next) return;
    if (!airDrops.has(next.cardId)) return void dealt.push({ ...next, faceUp: true });
    used.push({ ...next, faceUp: true });
    for (let i = 0; i < 3; i++) deal();
  };
  for (let i = 0; i < DROP_ZONE; i++) deal();
  const cratesY = upper + PLACE.h + BETWEEN + NAME;
  const dropRow = rowOf(DROP_ZONE_ROOM, CRATE, CRATE);
  // (Right of the middle, leaving room for the bags.)
  const dropX = middle - dropRow.w / 2 + 56;
  const spotY = cratesY + GAP - ROOM;
  const crateStep = CRATE + 2 * ROOM + 24;
  lay(spot('Crates', dropX - crateStep, spotY, crate), pile);
  const drop = zone('Drop Zone', dropX, cratesY, dropRow, { look: 'filled', color: PIECE_COLORS.Gold, opacity: 0.6 });
  dealt.forEach((c, i) => lay({ x: drop.x + (i - (DROP_ZONE_ROOM - 1) / 2) * (CRATE + GAP), y: drop.y }, [c]));
  lay(spot('Used crates', dropX + dropRow.w + 24, spotY, crate), used);
  const cube = (color: string) => [{ piece: { ...newPiece('meeple', ids(), { x: 0, y: 0 }, 6, 'cube'), color, scale: 0.6 } }];
  const bagY = drop.y - 4;
  const damage = add('bag', left + 44, bagY, { color: PIECE_COLORS.Red, scale: 0.8 });
  const supers = add('bag', left + 128, bagY, { color: PIECE_COLORS.Blue, scale: 0.8 });
  add('text', damage.x, bagY + 54, { label: 'Damage', scale: 0.7 });
  add('text', supers.x, bagY + 54, { label: 'Super', scale: 0.7 });
  add('marker', left + WIDTH - 36, drop.y);

  // The scrappers' and gear's piles, and the used gear.
  const cardsY = cratesY - NAME + CRATES_ROW_H + NAME;
  const pileStep = CARD_W + 2 * ROOM + 14;
  const usedRow = rowOf(4, CARD_W, CARD_H);
  const rowLeft = left + WIDTH - (KICKSTACK_PILES.length * pileStep + usedRow.w);
  const pileOf = new Map<string, string>(KICKSTACK_CARDS.flatMap((c) => ('pile' in c ? [[c.name, c.pile] as const] : [])));
  KICKSTACK_PILES.forEach((name, i) => {
    lay(spot(name, rowLeft + i * pileStep, cardsY + GAP - ROOM, card), shuffled(copies(cards, (n) => pileOf.get(n) === name), random));
  });
  zone('Used gear', rowLeft + KICKSTACK_PILES.length * pileStep, cardsY, usedRow, { look: 'dashed' });

  // Under it all: how to begin, and the quick reference.
  if (reference) {
    const w = Math.round((REFERENCE_H * reference.w) / reference.h);
    const y = top + HEIGHT + BETWEEN;
    add('art', middle + 20 + w / 2, y + REFERENCE_H / 2, { image: reference.image, w, h: REFERENCE_H, locked: true });
    add('text', middle - 20 - 250, y + REFERENCE_H / 2, {
      w: 480,
      label: [
        'Each player takes a crew. Leave spare crews where they are.',
        'The first player takes 1 action on their first turn. Every other turn is 3.',
        'Grab: move crates from the Drop Zone to Carrying.',
        'Stack: move them onto your pad, two high at most.',
        'Kick: put the crates you use in Used crates, then draw from the pile whose back shows that shape.',
        'Damage: draw a red cube from the bag and put it on the card.',
        'Super gear: put a blue cube on it. It does 1 more damage.',
      ].join('\n\n'),
    });
  }

  let table: SandboxTable = { ...t, stacks, pieces, hideHands: true, focus: { x: left - 20, y: top - 10, w: WIDTH + 40, h: HEIGHT + 20 } };
  table = putInBag(table, damage.id, cube(PIECE_COLORS.Red), true);
  return putInBag(table, supers.id, cube(PIECE_COLORS.Blue), true);
}
