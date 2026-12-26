// Telling a die-cut card (a shaped picture, see-through round it) from an ordinary one whose picture only has clear
// rounded corners. Both are kept as PNG, so the path alone can't say; each picture is looked at once, then remembered.
import { useEffect, useState } from 'react';

import { isCardShaped } from './images';
import { imageUri, isSeeThrough } from './storage';

/** Pictures looked at so far: whether each is die-cut. */
const known = new Map<string, boolean>();
/** Pictures being looked at. */
const looking = new Map<string, Promise<boolean>>();

function lookAt(path: string): Promise<boolean> {
  let found = looking.get(path);
  if (!found) {
    found = isCardShaped(imageUri(path)).then((shaped) => {
      known.set(path, !shaped);
      return !shaped;
    });
    looking.set(path, found);
  }
  return found;
}

/** Whether a picture's known to be die-cut, as looked at so far (see useDieCut, which looks). */
export const knownDieCut = (path: string | null | undefined) => !!path && known.get(path) === true;

/**
 * Whether a card's picture is die-cut: see-through and not card-shaped. Not, until it's been looked at (so an
 * ordinary card never shows as die-cut, even for a moment).
 */
export function useDieCut(path: string | null | undefined): boolean {
  const see = !!path && isSeeThrough(path);
  const [, seen] = useState(0);
  useEffect(() => {
    if (!see || !path || known.has(path)) return;
    let live = true;
    lookAt(path).then(
      () => live && seen((n) => n + 1),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [path, see]);
  return see && !!path && known.get(path) === true;
}
