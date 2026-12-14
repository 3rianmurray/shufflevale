import { StyleSheet } from 'react-native';

import { colors } from '../../theme';

/** What the tool pages share. */
export const parts = StyleSheet.create({
  // The buttons stay together in the middle on a wide screen, rather than stretching across it.
  controls: { width: '100%', maxWidth: 440, alignSelf: 'center', gap: 8 },
  row: { flexDirection: 'row', gap: 8 },
  grow: { flex: 1 },
  wide: { flex: 2 },
  big: { color: colors.text, fontSize: 28, fontWeight: '700', textAlign: 'center' },
  // Room above and below the dice total, clear of the tabs and the dice.
  total: { marginTop: 16, marginBottom: 12 },
  hint: { color: colors.textMuted, fontSize: 13, textAlign: 'center' },
  area: { flex: 1 },
  middle: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  // A dark panel on the cloth, as the top bar's buttons are.
  panel: { backgroundColor: 'rgba(8,18,26,0.55)', borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.22)' },
});
