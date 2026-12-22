// Adding what's in a Shufflevale file: from the home screen's menu, or a file opened in the app from elsewhere
// (Files, Messages, Mail, AirDrop: see app/open.tsx). Its decks go at the top of the list (a table's in a group
// named for it), and its tables with the rest, pointed at the decks as added, their pieces' pictures saved. A
// backup saved in parts is added from all its parts together. Opening a file is free (sharing and backing up are
// Pro's); its cards need room in the free version, as any new cards do.
//
// Decks and tables already here (the same one, by where it came from, or a deck the same in every way: see
// deckMatch) aren't added twice: each can use the one here, update it, or be kept as well (see `FilePlan`).
import { Alert } from 'react-native';

import { useDecks } from './DecksContext';
import { cardsByDeck, DeckFileError, deckIdsOn, pictureData, remapTable } from './deckFile';
import type { DeckIdMap, UnpackedDeck, UnpackedFile } from './deckFile';
import { lineage, matchDeck, matchTable } from './deckMatch';
import type { DeckMatch } from './deckMatch';
import { checkParts, dropCopies, readFileAt } from './deckExport';
import type { OpenedFile } from './deckExport';
import * as haptics from './haptics';
import { newId } from './id';
import { remapKit } from './kitFile';
import { addKitGroups } from './kitGroups';
import { cardRoom } from './limits';
import { pictureComparer } from './pictureCompare';
import { playThemeKey, setPlayTheme } from './playThemes';
import { exampleAllowances, usePro } from './pro';
import { addTableGroups, createSandboxWith, replaceSandbox, sandboxes } from './sandboxStore';
import { saveImageData } from './storage';
import type { Session } from './types';
import { showUndo } from './undoBar';

/** Where the table's own pictures (tokens, custom art) are kept, as on the table (see SandboxTable). */
const TOKEN_PICTURES = 'tokens';

/** "3 decks", "1 table"… */
const count = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : 's'}`;

/** What a file holds, in words: "“Monsters” and the table “Zombicide”", "3 decks", "the table “Dice”"… */
export function fileSummary(found: UnpackedFile): string {
  const decks = found.decks.length === 1 ? `“${found.decks[0].name}”` : found.decks.length ? `${found.decks.length} decks` : '';
  const tables = found.tables.length === 1 ? `the table “${found.tables[0].name}”` : found.tables.length ? `${found.tables.length} tables` : '';
  const kits = found.kits.length === 1 ? `the kit “${found.kits[0].name}”` : found.kits.length ? `${found.kits.length} kits` : '';
  return listed([decks, tables, kits]);
}

/** “a”, “a and b”, “a, b and c” (leaving out what's empty). */
function listed(parts: string[]): string {
  const said = parts.filter(Boolean);
  return said.length > 1 ? `${said.slice(0, -1).join(', ')} and ${said.at(-1)}` : (said[0] ?? '');
}

/**
 * A table's file (one table, and only decks its cards come from, in no groups of their own): the group its decks
 * are kept together in, named for it (e.g. “Zombicide Decks”). None for anything else.
 */
function tableGroup(found: UnpackedFile): string | undefined {
  const [table, more] = found.tables;
  if (!table || more || !found.decks.length || found.groups.length) return undefined;
  const onTable = deckIdsOn(table);
  return found.decks.every((d) => !d.fileId || onTable.has(d.fileId)) ? `${table.name} Decks` : undefined;
}

/** What's done with a file's deck that's here already: use the one here, update it to the file's, or add it too. */
export type DeckChoice = 'use' | 'update' | 'keep';
/** What's done with a file's table that's here already: replace the one here, or add it too. */
export type TableChoice = 'replace' | 'keep';

/** Which of a file's decks, tables and kits are here already (each, in the file's order: the match, or null). */
export interface FilePlan {
  decks: (DeckMatch | null)[];
  tables: (string | null)[];
  kits: (string | null)[];
}
export interface FileChoices {
  decks: (DeckChoice | null)[];
  tables: (TableChoice | null)[];
  /** As a table's: replace the one here, or keep both. */
  kits: (TableChoice | null)[];
}

/** Anything in the file is here already. */
export const anyMatches = (plan: FilePlan) => plan.decks.some(Boolean) || plan.tables.some(Boolean) || plan.kits.some(Boolean);

/** The choices to start with: a changed deck updates the one here; the same one is used; a table replaces its own. */
export function defaultChoices(plan: FilePlan): FileChoices {
  return {
    decks: plan.decks.map((m) => (!m ? null : m.how === 'id' && !m.identical ? 'update' : 'use')),
    tables: plan.tables.map((m) => (m ? 'replace' : null)),
    kits: plan.kits.map((m) => (m ? 'replace' : null)),
  };
}

/**
 * A file read but held for its choices (see app/open.tsx): handed over from the home screen, which then leaves it
 * (and its `done`) to that screen.
 */
let held: { file: OpenedFile; plan: FilePlan } | null = null;
export const holdFile = (file: OpenedFile, plan: FilePlan) => {
  held?.file.done();
  held = { file, plan };
};
export const takeHeldFile = () => {
  const f = held;
  held = null;
  return f;
};

/**
 * Adding a file's decks and tables, saying what was added: `addFile` for one file, read; `addParts` for every part
 * of a file saved in parts, picked together. (A function of the screen's decks, so a hook.)
 */
export function useFileImport() {
  const { decks: own, importDecks, updateFromFile, sessions, createSession, updateSession } = useDecks();
  const pro = usePro();

  /** Which of a file's decks and tables are here already. */
  const planFile = (found: UnpackedFile): FilePlan => {
    const same = pictureComparer().withFile;
    const takenDecks = new Set<string>();
    const decks = found.decks.map((u) => {
      const m = matchDeck(u, own, same, takenDecks);
      if (m) takenDecks.add(m.deckId);
      return m;
    });
    const takenTables = new Set<string>();
    const tables = found.tables.map((t) => {
      const m = matchTable(t, sandboxes(), takenTables);
      if (m) takenTables.add(m);
      return m;
    });
    // A kit is known by where it came from, as a table is.
    const takenKits = new Set<string>();
    const kits = found.kits.map((k) => {
      const m = k.origin ? sessions.find((s) => !takenKits.has(s.id) && lineage(s) === k.origin) : undefined;
      if (m) takenKits.add(m.id);
      return m?.id ?? null;
    });
    return { decks, tables, kits };
  };

  /** How many new cards a file would add, as chosen (each once, as the free version's limit counts them). */
  const cardsIn = (found: UnpackedFile, plan?: FilePlan, choices?: FileChoices) =>
    found.decks.reduce((n, d, i) => {
      const m = plan?.decks[i];
      const choice = choices?.decks[i];
      if (!m || choice === 'keep' || !choice) return n + d.cards.length;
      if (choice === 'use') return n;
      return n + Math.max(0, d.cards.length - (own.find((o) => o.id === m.deckId)?.cards.length ?? 0));
    }, 0);
  /** Whether a file's cards fit in the room the free version has left (always, with Pro). */
  const fits = (found: UnpackedFile, plan?: FilePlan, choices?: FileChoices) => cardsIn(found, plan, choices) <= cardRoom(own, exampleAllowances(), pro);

  /** Notes in `map` where a file's deck (and its cards) went: `deck`'s cards in the file's order. */
  const note = (map: DeckIdMap, u: UnpackedDeck, deck: { id: string; cards: { id: string }[] }) => {
    if (!u.fileId) return;
    const cards = new Map<string, string>();
    u.cards.forEach((c, j) => {
      if (c.fileId && deck.cards[j]) cards.set(c.fileId, deck.cards[j].id);
    });
    map.set(u.fileId, { id: deck.id, cards });
  };

  /** Adds decks, noting in `map` where each of them (and its cards) went, for tables' cards to point at. */
  const addDecks = (decks: UnpackedDeck[], map: DeckIdMap, options?: Parameters<typeof importDecks>[1]) => {
    const added = importDecks(decks, options);
    decks.forEach((d, i) => added[i] && note(map, d, added[i]));
    return added;
  };

  /** Saves a file's pieces' and dice's pictures as they're asked for, each once however many use it. */
  const pictureSaver = (found: UnpackedFile) => {
    const saved = new Map<string, string>();
    return (key: string) => {
      const image = found.images[key];
      if (!image) return undefined;
      if (!saved.has(key)) saved.set(key, saveImageData(TOKEN_PICTURES, image.ext, pictureData(image)));
      return saved.get(key);
    };
  };

  /** A file's table pointed at its decks as added (see `addDecks`), its pictures saved. */
  const tablesLaid = (found: UnpackedFile, map: DeckIdMap, picture = pictureSaver(found)) => found.tables.map((t) => remapTable(t, map, newId, picture));

  /**
   * Adds a file's kits, pointed at its decks as added, or puts one in place of the kit here, as chosen. Says which
   * were added, and which replaced (as they were, to undo).
   */
  const addKits = (found: UnpackedFile, map: DeckIdMap, picture: (key: string) => string | undefined, plan?: FilePlan, choices?: FileChoices) => {
    const decks = new Map([...map].map(([from, to]) => [from, to.id]));
    const added: { id: string; name: string }[] = [];
    const replaced: Session[] = [];
    // Where each of the file's kits went, for its kit groups (a backup's).
    const ids: string[] = [];
    // (Last first: each new one goes at the top, so they end up in the file's order.)
    for (let i = found.kits.length - 1; i >= 0; i--) {
      const kit = remapKit(found.kits[i], decks, newId, picture);
      const here = choices?.kits[i] === 'replace' ? sessions.find((s) => s.id === plan?.kits[i]) : undefined;
      if (here) {
        replaced.unshift(here);
        updateSession(here.id, kit);
        ids[i] = here.id;
        continue;
      }
      // Kept beside the one here, it's a kit of its own.
      const made = createSession(kit.name, kit.deckIds, kit.tools, kit.order, plan?.kits[i] ? undefined : kit.origin);
      const theme = found.kits[i].theme;
      if (theme) setPlayTheme(playThemeKey('', made.id), theme);
      added.unshift(made);
      ids[i] = made.id;
    }
    addKitGroups(found.kitGroups, ids);
    return { added, replaced };
  };

  /**
   * Adds one file (opening one is free; its new cards need room in the free version, as any new cards do). With a
   * plan (see `planFile`), decks and tables here already are used, updated or replaced as chosen; with anything
   * updated or replaced, Undo is offered for a moment (see undoBar); otherwise what was added is said, through `tell`
   * (an alert now, unless the caller shows it later: one put up as a sheet closes can leave the screen stuck).
   */
  const addFile = (found: UnpackedFile, plan?: FilePlan, choices?: FileChoices, tell: (title: string, message?: string) => void = (title, message) => Alert.alert(title, message)) => {
    if (!fits(found, plan, choices)) {
      throw new DeckFileError(`It has ${count(cardsIn(found, plan, choices), 'card')}, more than the free version has room for. Shufflevale Pro removes the limit.`);
    }
    const map: DeckIdMap = new Map();
    const fresh: UnpackedDeck[] = [];
    const updated: string[] = [];
    const updatedNames: string[] = [];
    found.decks.forEach((u, i) => {
      const m = plan?.decks[i];
      const choice = choices?.decks[i];
      if (!m || !choice || choice === 'keep') return fresh.push(u);
      if (choice === 'use') {
        if (u.fileId) map.set(u.fileId, { id: m.deckId, cards: m.cards });
        return;
      }
      const deck = updateFromFile(m.deckId, u, pictureComparer().withFile);
      if (!deck) return fresh.push(u);
      note(map, u, deck);
      updated.push(deck.id);
      updatedNames.push(deck.name);
    });
    // Only the decks added go in a table's group, or the file's groups (those they're in).
    const groupName = fresh.length ? tableGroup(found) : undefined;
    const groups = found.groups.filter((g) => fresh.some((d) => d.fileGroup === g.fileId));
    const added = addDecks(fresh, map, { groupName, groups });
    const picture = pictureSaver(found);
    const laid = tablesLaid(found, map, picture);
    const kits = addKits(found, map, picture, plan, choices);
    const replaced: string[] = [];
    const addedTables: string[] = [];
    const tableNames: { replaced: string[]; added: string[] } = { replaced: [], added: [] };
    // Where each of the file's tables went, for its table groups (a backup's).
    const tableIds = found.tables.map((t, i) => {
      const m = plan?.tables[i];
      if (m && choices?.tables[i] === 'replace') {
        replaceSandbox(m, laid[i]);
        replaced.push(m);
        tableNames.replaced.push(t.name);
        return m;
      }
      const id = createSandboxWith(t.name, (empty) => ({ ...empty, ...laid[i] })).id;
      addedTables.push(id);
      tableNames.added.push(t.name);
      return id;
    });
    addTableGroups(found.tableGroups, tableIds);
    haptics.success();
    if (updated.length || replaced.length || kits.replaced.length) {
      // Something here changed: what changed, and a moment to undo all of it.
      const addedCounts = listed([
        added.length ? count(added.length, 'deck') : '',
        addedTables.length ? count(addedTables.length, 'table') : '',
        kits.added.length ? count(kits.added.length, 'kit') : '',
      ]);
      const what = [
        updated.length === 1 ? `updated “${updatedNames[0]}”` : updated.length ? `updated ${count(updated.length, 'deck')}` : '',
        replaced.length === 1 ? `replaced “${tableNames.replaced[0]}”` : replaced.length ? `replaced ${count(replaced.length, 'table')}` : '',
        kits.replaced.length === 1 ? `replaced “${kits.replaced[0].name}”` : kits.replaced.length ? `replaced ${count(kits.replaced.length, 'kit')}` : '',
        addedCounts ? `added ${addedCounts}` : '',
      ].filter(Boolean);
      const label = what.join(', ');
      showUndo({
        label: label[0].toUpperCase() + label.slice(1),
        addedDecks: added.map((d) => d.id),
        addedTables,
        updatedDecks: updated,
        replacedTables: replaced,
        addedKits: kits.added.map((k) => k.id),
        replacedKits: kits.replaced,
      });
      return;
    }
    const summary = listed([
      added.length === 1 ? `“${added[0].name}”` : added.length ? count(added.length, 'deck') : '',
      addedTables.length === 1 ? `the table “${tableNames.added[0]}”` : addedTables.length ? count(addedTables.length, 'table') : '',
      kits.added.length === 1 ? `the kit “${kits.added[0].name}”` : kits.added.length ? count(kits.added.length, 'kit') : '',
    ]);
    tell(
      summary ? `Added ${summary}` : 'Nothing new to add',
      groupName && added.length ? `Its decks are in the group “${groupName}”, at the top of your decks.` : added.length ? 'New decks are at the top of your decks.' : undefined,
    );
  };

  /**
   * Adds every part of a file saved in parts (copies of them, which go once they're read), one part at a time so
   * only one is ever in memory. Throws a DeckFileError, with a message for the player, if they aren't all the parts
   * of one, or one can't be read.
   */
  const addParts = async (uris: string[]) => {
    try {
      const parts = checkParts(uris);
      const map: DeckIdMap = new Map();
      const known = new Map<string, Set<string>>();
      const withTables: string[] = [];
      let decks = 0;
      let tables = 0;
      // Decks first, the last part's first: each part's go above those after, so they end up in order.
      for (const uri of [...parts].reverse()) {
        const found = await readFileAt(uri);
        addDecks(found.decks, map);
        for (const [id, cards] of cardsByDeck(found.decks)) known.set(id, cards);
        decks += found.decks.length;
        if (found.tables.length) withTables.unshift(uri);
      }
      // Then the tables, whose cards can come from any part's decks.
      for (const uri of withTables) {
        const found = await readFileAt(uri, known);
        for (const [i, laid] of tablesLaid(found, map).entries()) createSandboxWith(found.tables[i].name, (empty) => ({ ...empty, ...laid }));
        tables += found.tables.length;
      }
      haptics.success();
      Alert.alert(
        `Added ${[decks ? count(decks, 'deck') : '', tables ? count(tables, 'table') : ''].filter(Boolean).join(' and ')}`,
        decks ? 'New decks are at the top of your decks.' : undefined,
      );
    } finally {
      dropCopies(uris);
    }
  };

  return { addFile, addParts, fits, cardsIn, planFile };
}
