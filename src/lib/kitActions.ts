// Share and Back up for a kit's menus, as decks and tables have (part of Pro: without it, they open the Pro screen).
import { router } from 'expo-router';

import { kitFile } from './deckExport';
import { backUpWithNotice, shareWithNotice } from './fileActions';
import { chosenPlayTheme, playThemeKey } from './playThemes';
import { usePro } from './pro';
import type { Deck, Session } from './types';

export function useKitFileActions(kit: Session | undefined, decks: Deck[]) {
  const pro = usePro();
  if (!kit) return [];
  const openPro = () => router.push({ pathname: '/pro', params: { reason: 'files' } });
  const file = () => kitFile({ ...kit, theme: chosenPlayTheme(playThemeKey('', kit.id)) }, decks);
  return [
    { label: 'Share kit', pro: !pro, opensModal: pro, onPress: pro ? () => shareWithNotice(file()) : openPro },
    { label: 'Back up kit', pro: !pro, opensModal: pro, onPress: pro ? () => backUpWithNotice(file()) : openPro },
  ];
}
