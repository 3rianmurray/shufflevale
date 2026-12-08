// What online tables show (see lib/online): how the table's doing, and joining or sharing one.
import { router } from 'expo-router';
import { useEffect } from 'react';
import { ActivityIndicator, Alert, Pressable, Share, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { whileBusy } from '../lib/busy';
import { useDecks } from '../lib/DecksContext';
import { askName } from '../lib/names';
import { endTurn, joinOnline, openOnline, setOnlineDecks, startOnline, useOnline } from '../lib/online/room';
import type { SandboxTable } from '../lib/sandbox';
import { colors } from '../theme';
import { Text } from './Text';

/** Keeps online tables able to reach the app's decks. Draws nothing. */
export function OnlineBridge() {
  const { decks, addSharedDeck } = useDecks();
  useEffect(() => setOnlineDecks({ decks, addSharedDeck }), [decks, addSharedDeck]);
  return null;
}

/** Over an online table: that it's online (or why it can't be played yet). Keeps it in step while it's shown. */
export function OnlineStatus({ id }: { id: string }) {
  const online = useOnline(id);
  const insets = useSafeAreaInsets();
  const room = online?.room;
  useEffect(() => (room ? openOnline(id) : undefined), [id, room]);
  if (!online) return null;
  const connecting = online.status === 'connecting';
  const text = online.notice ?? (connecting ? 'Connecting…' : online.status === 'offline' ? 'Reconnecting…' : `Online · ${online.code}`);
  return (
    // Till it's caught up, it takes every touch (but not the top bar's, which is over it).
    <View style={[StyleSheet.absoluteFill, connecting && styles.wait]} pointerEvents={connecting ? 'auto' : 'box-none'}>
      <View style={[styles.row, { top: insets.top + 50 }]} pointerEvents="box-none">
        <View style={styles.pill} pointerEvents="none">
          {connecting && !online.notice ? <ActivityIndicator color={colors.accent} size="small" /> : null}
          <Text style={styles.text}>{text}</Text>
        </View>
        {connecting ? null : online.turn?.seat === online.seat ? (
          <View style={styles.pill} pointerEvents="none">
            <Text style={[styles.text, styles.faint]}>Turn ended</Text>
          </View>
        ) : (
          <Pressable style={({ pressed }) => [styles.pill, styles.button, pressed && styles.pressed]} hitSlop={8} onPress={() => endTurn(id)} accessibilityRole="button">
            <Text style={[styles.text, styles.buttonText]}>End turn</Text>
          </Pressable>
        )}
      </View>
    </View>
  );
}

const shareCode = (code: string) =>
  Alert.alert(code, undefined, [
    { text: 'Share', onPress: () => void Share.share({ message: `Join my Shufflevale Online table: ${code}` }) },
    { text: 'Done', style: 'cancel' },
  ]);

/** The code to join a table by: putting it online first, if it isn't. */
export async function playOnline(table: SandboxTable, code?: string) {
  if (code) return shareCode(code);
  try {
    shareCode(await whileBusy('Putting this table online')(() => startOnline(table)));
  } catch (e) {
    console.warn('Could not start online', e);
    Alert.alert('Couldn’t go online', 'Please try again in a moment.');
  }
}

/** Asks for a table's code, and joins it. */
export function askToJoin() {
  askName('Table code', '', async (code) => {
    try {
      const got = await whileBusy('Joining')(() => joinOnline(code));
      if (got === 'none') Alert.alert('No table with that code');
      else if (got === 'full') Alert.alert('That table is full');
      else router.push({ pathname: '/sandbox/[id]', params: { id: got.id } });
    } catch (e) {
      console.warn('Could not join', e);
      Alert.alert('Couldn’t join', 'Please try again in a moment.');
    }
  });
}

const styles = StyleSheet.create({
  wait: { backgroundColor: 'rgba(0,0,0,0.35)' },
  row: { position: 'absolute', alignSelf: 'center', flexDirection: 'row', gap: 8 },
  button: { backgroundColor: colors.accent },
  buttonText: { color: colors.accentText },
  pressed: { opacity: 0.7 },
  faint: { opacity: 0.6 },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 14,
    backgroundColor: 'rgba(8,18,26,0.7)',
  },
  text: { color: colors.text, fontSize: 13, fontWeight: '600' },
});
