// Asking for an App Store rating with Apple's own prompt (expo-store-review), now and then, at a good moment (see
// reviewRules.ts for when). Apple decides whether it actually shows, and shows it at most 3 times a year. Builds
// without the store review module (before 2.6.0) just never ask.

import { requireOptionalNativeModule } from 'expo';

import { asked, shouldAsk, withDayUsed } from './reviewRules';
import { loadSettings, saveSettings } from './storage';

type StoreReview = typeof import('expo-store-review');

/**
 * The store review module, or null in builds without it. Whether the build has it is asked first, and it's only loaded
 * if so: a package that fails as it's loaded closes the app, even inside a try (the bundler reports it as fatal before
 * the catch is reached).
 */
function storeReview(): StoreReview | null {
  if (!requireOptionalNativeModule('ExpoStoreReview')) return null;
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('expo-store-review') as StoreReview;
}

/** Notes today as a day the app was used (once a day, however often it opens). */
export function noteDayUsed() {
  const settings = loadSettings();
  const next = withDayUsed(settings.review ?? {}, Date.now());
  if (next !== settings.review) saveSettings({ ...settings, review: next });
}

/**
 * Asks for a rating if now's a good time (see `shouldAsk`): called at the end of something satisfying, e.g. back
 * on the home screen from a deck, kit or table. `ownCards` is how many cards of their own the player has.
 */
export async function maybeAskForReview(ownCards: number) {
  const settings = loadSettings();
  const state = settings.review ?? {};
  const now = Date.now();
  if (!shouldAsk(state, ownCards, now)) return;
  const m = storeReview();
  if (!m) return;
  try {
    if (!(await m.isAvailableAsync())) return;
    saveSettings({ ...loadSettings(), review: asked(state, now) });
    await m.requestReview();
  } catch (e) {
    console.warn('Rating prompt failed', e);
  }
}

