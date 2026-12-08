// What online tables show (see lib/online): how the table's doing, and joining or sharing one.
import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useEffect } from 'react';
import { ActivityIndicator, Alert, Pressable, Share, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { whileBusy } from '../lib/busy';
import { useDecks } from '../lib/DecksContext';
import { askName } from '../lib/names';
import {
  endOnline,
  isGuestTable,
  joinOnline,
  leaveOnline,
  openOnline,
  putAway,
  removePlayer,
  seatsTaken,
  setOnlineDecks,
  startOnline,
  tidyOnline,
  useOnline,
} from '../lib/online/room';
import type { SandboxTable } from '../lib/sandbox';
import { colors } from '../theme';
import { Text } from './Text';

/** Keeps online tables able to reach the app's decks. Draws nothing. */
export function OnlineBridge() {
  const { decks } = useDecks();
  useEffect(() => setOnlineDecks({ decks }), [decks]);
  // Once, as the app opens (after the decks are known, just above).
  useEffect(() => tidyOnline(), []);
  return null;
}

/** Over an online table: something to say, or why it can't be played (yet). Keeps it in step while it's shown. */
export function OnlineStatus({ id }: { id: string }) {
  const online = useOnline(id);
  const insets = useSafeAreaInsets();
  const room = online?.room;
  useEffect(() => (room ? openOnline(id) : undefined), [id, room]);
  if (!online) return null;
  const connecting = online.status === 'connecting';
  const text = online.closed ?? online.notice ?? (connecting ? 'Connecting…' : null);
  if (!text) return null;
  return (
    // Till it's caught up, it takes every touch (but not the top bar's, which is over it).
    <View style={[StyleSheet.absoluteFill, connecting && styles.wait]} pointerEvents={connecting ? 'auto' : 'box-none'}>
      <View style={[styles.row, { top: insets.top + 50 }]} pointerEvents="box-none">
        <View style={styles.pill} pointerEvents="none">
          {connecting && !online.notice && !online.closed ? <ActivityIndicator color={colors.accent} size="small" /> : null}
          <Text style={styles.text}>{text}</Text>
        </View>
        {online.closed ? (
          <Pressable
            style={({ pressed }) => [styles.pill, styles.button, pressed && styles.pressed]}
            hitSlop={8}
            onPress={() => leaveScreen(id, () => putAway(id))}
            accessibilityRole="button">
            <Text style={[styles.text, styles.buttonText]}>{isGuestTable(id) ? 'Remove table' : 'Done'}</Text>
          </Pressable>
        ) : null}
        {/* (No End turn button till it notifies the others: see endTurn.) */}
      </View>
    </View>
  );
}

/** Leaves a guest's table's screen, then does something that takes the table away. (A host's stays.) */
function leaveScreen(id: string, then: () => void) {
  if (!isGuestTable(id)) return then();
  if (router.canGoBack()) router.back();
  else router.replace('/');
  // Once it's slid away.
  setTimeout(then, 600);
}

/** Asks, then a guest leaves a table. */
export function confirmLeave(id: string, name: string, onCancel?: () => void, here = false) {
  Alert.alert(`Leave “${name}”?`, undefined, [
    { text: 'Cancel', style: 'cancel', onPress: onCancel },
    { text: 'Leave', style: 'destructive', onPress: () => (here ? leaveScreen(id, () => void leaveOnline(id)) : void leaveOnline(id)) },
  ]);
}

/** Asks, then the host ends a table for everyone. */
export function confirmEnd(id: string, name: string, then?: () => void, onCancel?: () => void) {
  Alert.alert(`End “${name}” for everyone?`, undefined, [
    { text: 'Cancel', style: 'cancel', onPress: onCancel },
    {
      text: 'End table',
      style: 'destructive',
      onPress: async () => {
        try {
          await whileBusy('Ending')(() => endOnline(id));
          then?.();
        } catch (e) {
          console.warn('Could not end', e);
          Alert.alert('Couldn’t end it', 'Please try again in a moment.');
        }
      },
    },
  ]);
}

/** The host's players: any of them can be removed; and a hand left behind put on the table. */
export async function managePlayers(id: string, table: SandboxTable, mySeat: number, onReturnHand: (seat: number) => void) {
  const name = (seat: number) => (/^Hand \d$/.test(table.handNames[seat] ?? '') ? `Player ${seat + 1}` : table.handNames[seat]);
  try {
    const taken = await seatsTaken(id);
    const others = taken.filter((s) => s !== mySeat);
    const left = table.hands.flatMap((h, s) => (h.length && !taken.includes(s) ? [s] : []));
    Alert.alert(others.length || left.length ? 'Players' : 'No one else has joined', undefined, [
      ...others.map((seat) => ({
        text: `Remove ${name(seat)}`,
        style: 'destructive' as const,
        onPress: () =>
          Alert.alert(`Remove ${name(seat)}?`, 'They won’t be able to join again.', [
            { text: 'Cancel', style: 'cancel' },
            {
              text: 'Remove',
              style: 'destructive',
              onPress: () => removePlayer(id, seat).catch(() => Alert.alert('Couldn’t remove them', 'Please try again in a moment.')),
            },
          ]),
      })),
      ...left.map((seat) => ({ text: `Put ${name(seat)}’s cards on the table`, onPress: () => onReturnHand(seat) })),
      { text: others.length || left.length ? 'Cancel' : 'OK', style: 'cancel' as const },
    ]);
  } catch (e) {
    console.warn('Could not get players', e);
    Alert.alert('Couldn’t get the players', 'Please try again in a moment.');
  }
}

const share = (code: string) => void Share.share({ message: `Join my Shufflevale Online table: ${code}` });

/** At the top of an online table's menu: its code, and sharing it. */
export function OnlineCode({ code }: { code: string }) {
  return (
    <View style={styles.codeBox}>
      <View>
        <Text style={styles.codeLabel}>Online code</Text>
        <Text style={styles.code}>{code}</Text>
      </View>
      <Pressable style={({ pressed }) => [styles.share, pressed && styles.pressed]} onPress={() => share(code)} accessibilityRole="button" accessibilityLabel="Share the code">
        <SymbolView name={{ ios: 'square.and.arrow.up', android: 'share', web: 'share' }} size={17} weight="semibold" tintColor={colors.accentText} />
        <Text style={styles.shareText}>Share</Text>
      </Pressable>
    </View>
  );
}

const shareCode = (code: string) =>
  Alert.alert(code, undefined, [
    { text: 'Share', onPress: () => share(code) },
    { text: 'Done', style: 'cancel' },
  ]);

/** Puts a table online, and shows the code to join it by. */
export async function playOnline(table: SandboxTable) {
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
      else if (got === 'removed') Alert.alert('You were removed from that table');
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
  codeBox: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: colors.surfaceRaised, borderRadius: 10, paddingVertical: 10, paddingLeft: 16, paddingRight: 10 },
  codeLabel: { color: colors.textMuted, fontSize: 12 },
  code: { color: colors.text, fontSize: 22, fontWeight: '700', letterSpacing: 3 },
  share: { flexDirection: 'row', alignItems: 'center', gap: 7, height: 40, paddingHorizontal: 16, borderRadius: 10, backgroundColor: colors.accent },
  shareText: { color: colors.accentText, fontSize: 15, fontWeight: '700' },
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
