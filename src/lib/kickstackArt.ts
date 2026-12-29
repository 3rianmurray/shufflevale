// Kickstack's pictures (see kickstack.ts), drawn for the app: its crates, scrappers and gear, a back for each pile (which
// shows the stack of crates that earns a card from it), and its quick reference.
import { File, Paths } from 'expo-file-system';

import type { ReadyCard } from './DecksContext';
import { KICKSTACK_CARDS, KICKSTACK_CRATES } from './kickstack';
import type { KickstackReference } from './kickstack';
import { fileOf } from './sampleDeck';
import { importImage, loadSettings, saveSettings } from './storage';

const ART: Record<string, number> = {
  'crate-red': require('../../assets/kickstack/crate-red.jpg'),
  'crate-super': require('../../assets/kickstack/crate-super.jpg'),
  'crate-mega': require('../../assets/kickstack/crate-mega.jpg'),
  'crate-trap': require('../../assets/kickstack/crate-trap.jpg'),
  'crate-air-drop': require('../../assets/kickstack/crate-air-drop.jpg'),
  'rookie-teal': require('../../assets/kickstack/rookie-teal.jpg'),
  'rookie-orange': require('../../assets/kickstack/rookie-orange.jpg'),
  'rookie-pink': require('../../assets/kickstack/rookie-pink.jpg'),
  'rookie-lime': require('../../assets/kickstack/rookie-lime.jpg'),
  'hauler': require('../../assets/kickstack/hauler.jpg'),
  'bruiser': require('../../assets/kickstack/bruiser.jpg'),
  'medic': require('../../assets/kickstack/medic.jpg'),
  'sneak': require('../../assets/kickstack/sneak.jpg'),
  'sharpshot': require('../../assets/kickstack/sharpshot.jpg'),
  'wrecker': require('../../assets/kickstack/wrecker.jpg'),
  'popgun': require('../../assets/kickstack/popgun.jpg'),
  'plunger-launcher': require('../../assets/kickstack/plunger-launcher.jpg'),
  'soda-sprayer': require('../../assets/kickstack/soda-sprayer.jpg'),
  'fizz-bomb': require('../../assets/kickstack/fizz-bomb.jpg'),
  'glue-bomb': require('../../assets/kickstack/glue-bomb.jpg'),
  'cluster-clucker': require('../../assets/kickstack/cluster-clucker.jpg'),
  'couch-cannon': require('../../assets/kickstack/couch-cannon.jpg'),
  'leaf-blaster': require('../../assets/kickstack/leaf-blaster.jpg'),
  'garbage-launcher': require('../../assets/kickstack/garbage-launcher.jpg'),
  'dumpster-tank': require('../../assets/kickstack/dumpster-tank.jpg'),
  'turbo-trolley': require('../../assets/kickstack/turbo-trolley.jpg'),
  'sky-tub': require('../../assets/kickstack/sky-tub.jpg'),
  'the-big-cheese': require('../../assets/kickstack/the-big-cheese.jpg'),
  'disco-ball-of-doom': require('../../assets/kickstack/disco-ball-of-doom.jpg'),
  'giant-magnet': require('../../assets/kickstack/giant-magnet.jpg'),
  'back-crate': require('../../assets/kickstack/back-crate.jpg'),
  'back-crew': require('../../assets/kickstack/back-crew.jpg'),
  'back-light': require('../../assets/kickstack/back-light.jpg'),
  'back-blast': require('../../assets/kickstack/back-blast.jpg'),
  'back-heavy': require('../../assets/kickstack/back-heavy.jpg'),
  'back-vehicle': require('../../assets/kickstack/back-vehicle.jpg'),
  'back-mega': require('../../assets/kickstack/back-mega.jpg'),
};
const REFERENCE = { art: require('../../assets/kickstack/reference.jpg'), w: 1100, h: 1700 };
/** Where a table's own pictures are kept (as SandboxTable keeps custom art's). */
const TOKEN_PICTURES = 'tokens';

/** The two decks' cards and backs, as files. */
export async function kickstackDecks(): Promise<Record<'crates' | 'cards', { cards: ReadyCard[]; back: string }>> {
  const files = new Map(await Promise.all(Object.entries(ART).map(async ([name, art]) => [name, await fileOf(art)] as const)));
  const file = (name: string) => files.get(name)!;
  return {
    crates: { cards: KICKSTACK_CRATES.map((c) => ({ uri: file(c.art), name: c.name, copies: c.copies })), back: file('back-crate') },
    // Scrappers have the deck's back; each kind of gear its own.
    cards: {
      cards: KICKSTACK_CARDS.map((c) => ({
        uri: file(c.art),
        name: c.name,
        copies: c.copies,
        ...('pile' in c && c.pile !== 'Recruits' ? { back: file(`back-${c.pile.toLowerCase()}`) } : {}),
      })),
      back: file('back-crew'),
    },
  };
}

/** The quick reference's picture, saved: as saved before, if it's still there; otherwise copied in now. */
export async function kickstackReference(): Promise<KickstackReference> {
  const { w, h } = REFERENCE;
  const kept = loadSettings().kickstackReference;
  if (kept && new File(Paths.document, kept).exists) return { image: kept, w, h };
  const image = importImage(TOKEN_PICTURES, await fileOf(REFERENCE.art));
  saveSettings({ ...loadSettings(), kickstackReference: image });
  return { image, w, h };
}
