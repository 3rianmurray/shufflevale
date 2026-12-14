// The dice on a kit's dice page: adding, removing, holding and rolling them, and where they lie on the screen.
import { rollDie } from './sandbox.ts';
import type { DicePage, KitDie } from './types';

/** The kinds of die a dice page offers. */
export const KIT_DIE_SIDES = [4, 6, 8, 10, 12, 20];
/** The most dice on one page: they still fit, big enough to tap. */
export const MAX_KIT_DICE = 20;

const newDie = (id: string, sides: number): KitDie => ({ id, sides, value: sides, angle: 0 });

/** A new dice page: two six-sided dice. `newId` names it and its dice. */
export function newDicePage(newId: () => string): DicePage {
  return { id: newId(), dice: [newDie(newId(), 6), newDie(newId(), 6)] };
}

export function addDie(page: DicePage, id: string, sides: number): DicePage {
  if (page.dice.length >= MAX_KIT_DICE) return page;
  return { ...page, dice: [...page.dice, newDie(id, sides)] };
}

/** Takes away the last die that isn't held (the last one, if all are). */
export function removeDie(page: DicePage): DicePage {
  if (!page.dice.length) return page;
  let at = page.dice.length - 1;
  while (at > 0 && page.dice[at].held) at--;
  if (page.dice[at].held) at = page.dice.length - 1;
  return { ...page, dice: page.dice.filter((_, i) => i !== at) };
}

export function toggleHold(page: DicePage, id: string): DicePage {
  return { ...page, dice: page.dice.map((d) => (d.id === id ? { ...d, held: !d.held } : d)) };
}

/** Rolls every die that isn't held. */
export function rollKit(page: DicePage, random: () => number = Math.random): DicePage {
  return {
    ...page,
    dice: page.dice.map((d) => (d.held ? d : { ...d, value: rollDie(d.sides, random), angle: Math.round(random() * 360) % 360 })),
  };
}

export const diceTotal = (page: DicePage) => page.dice.reduce((sum, d) => sum + d.value, 0);

/**
 * Where `count` dice lie in an area `width` × `height`: each die's middle, and its size, as big as they can be
 * in even rows (a short last row is centered).
 */
export function diceGrid(count: number, width: number, height: number, biggest = 130): { size: number; at: { x: number; y: number }[] } {
  if (count < 1 || width <= 0 || height <= 0) return { size: 0, at: [] };
  let best = { cols: 1, cell: 0 };
  for (let cols = 1; cols <= count; cols++) {
    const cell = Math.min(width / cols, height / Math.ceil(count / cols));
    if (cell > best.cell) best = { cols, cell };
  }
  const { cols, cell } = best;
  const rows = Math.ceil(count / cols);
  // Room between them: a die takes this much of its square.
  const size = Math.min(biggest, cell * 0.68);
  const step = Math.min(cell, biggest * 1.45);
  const top = (height - rows * step) / 2;
  const at = Array.from({ length: count }, (_, i) => {
    const row = Math.floor(i / cols);
    const inRow = row === rows - 1 ? count - row * cols : cols;
    return { x: (width - inRow * step) / 2 + (i % cols) * step + step / 2, y: top + row * step + step / 2 };
  });
  return { size, at };
}
