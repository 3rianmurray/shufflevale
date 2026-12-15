// Kit groups on the home screen: named groups of kits, as tables have (see the table groups in sandboxStore.ts).
// The groups, in order, and which group each kit is in, kept apart from the kits themselves (a kit replaced from a
// file keeps its group). The kits' own order is in DecksContext's sessions.
import { useSyncExternalStore } from 'react';

import type { FileTableGroup } from './deckFile';
import { withoutDeck } from './groups';
import type { DeckGroup, Placed } from './groups';
import { newId } from './id';
import { loadKitGroups, saveKitGroups } from './storage';
import type { TableGroups } from './storage';

let grouping: TableGroups | null = null;
const listeners = new Set<() => void>();
const current = () => (grouping ??= loadKitGroups());
const setGrouping = (next: TableGroups) => {
  grouping = next;
  saveKitGroups(next);
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

/** The kit groups, and which group each kit is in. Redraws when they change. */
export const useKitGroups = () => useSyncExternalStore(subscribe, current);
/** The same, as they are now (outside a screen). */
export const kitGrouping = () => current();

/** The kits (in their order) with the group each is in, for lib/groups' rows. */
export const placedKits = (kits: { id: string }[], g: TableGroups = current()): Placed[] => kits.map((k) => ({ id: k.id, groupId: g.groupOf[k.id] }));

export function createKitGroup(name: string): DeckGroup {
  const group: DeckGroup = { id: newId(), name };
  setGrouping({ ...current(), groups: [...current().groups, group] });
  return group;
}

export function renameKitGroup(id: string, name: string) {
  const g = current();
  setGrouping({ ...g, groups: g.groups.map((x) => (x.id === id ? { ...x, name } : x)) });
}

export function toggleKitGroup(id: string) {
  const g = current();
  setGrouping({ ...g, groups: g.groups.map((x) => (x.id === id ? { ...x, collapsed: !x.collapsed } : x)) });
}

/** The kits in a group. */
export const kitsInGroup = (id: string) => Object.keys(current().groupOf).filter((k) => current().groupOf[k] === id);

/** Deletes a group: its kits stay, out of any group (deleting them too is left to the caller). */
export function deleteKitGroup(id: string) {
  const g = current();
  const groupOf = { ...g.groupOf };
  for (const k of kitsInGroup(id)) delete groupOf[k];
  setGrouping({ groups: g.groups.filter((x) => x.id !== id), groupOf });
}

/** A kit's gone (`kits` as they were, in order): it leaves its group, and any group just above it stays put. */
export function kitGone(id: string, kits: { id: string }[]) {
  const g = current();
  if (!g.groupOf[id] && !g.groups.some((x) => x.before === id)) return;
  const { [id]: _gone, ...groupOf } = g.groupOf;
  setGrouping({ groups: withoutDeck(g.groups, placedKits(kits, g), id), groupOf });
}

/** A copy of a kit goes in the same group as the kit. */
export function kitCopied(from: string, to: string) {
  const g = current();
  if (g.groupOf[from]) setGrouping({ ...g, groupOf: { ...g.groupOf, [to]: g.groupOf[from] } });
}

/** The groups and each kit's group, as a drag on the home screen left them. */
export function setKitGrouping(groups: DeckGroup[], groupOf: Record<string, string | undefined>) {
  const kept: Record<string, string> = {};
  for (const [k, gid] of Object.entries(groupOf)) if (gid) kept[k] = gid;
  setGrouping({ groups, groupOf: kept });
}

/**
 * The kit groups to go in a file, as its table groups do: each group's kits by their places among `kits`, and the
 * kit it lies just above.
 */
export function fileKitGroups(kits: { id: string }[], g: TableGroups = current()): FileTableGroup[] {
  const at = new Map(kits.map((k, i) => [k.id, i]));
  return g.groups.flatMap((group) => {
    const members = kits.flatMap((k, i) => (g.groupOf[k.id] === group.id ? [i] : []));
    if (!members.length) return [];
    const before = group.before === undefined ? undefined : at.get(group.before);
    return [{ name: group.name, ...(group.collapsed ? { collapsed: true } : {}), tables: members, ...(before !== undefined ? { before } : {}) }];
  });
}

/**
 * A file's kit groups, added as new groups at the end: `ids` is where each of the file's kits went (by its place in
 * the file). A kit already in a group here (one replaced from the file) stays in it.
 */
export function addKitGroups(fileGroups: FileTableGroup[], ids: (string | undefined)[]) {
  if (!fileGroups.length) return;
  const g = current();
  const groupOf = { ...g.groupOf };
  const made: DeckGroup[] = [];
  for (const fg of fileGroups) {
    const members = fg.tables.flatMap((i) => {
      const id = ids[i];
      return id && !(groupOf[id] && g.groups.some((x) => x.id === groupOf[id])) ? [id] : [];
    });
    if (!members.length) continue;
    const id = newId();
    const before = fg.before === undefined ? undefined : ids[fg.before];
    made.push({ id, name: fg.name, ...(fg.collapsed ? { collapsed: true } : {}), ...(before ? { before } : {}) });
    for (const k of members) groupOf[k] = id;
  }
  if (made.length) setGrouping({ groups: [...g.groups, ...made], groupOf });
}
