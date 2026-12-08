// What online tables show (see lib/online): how the table's doing, and joining or sharing one.
import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, AppState, Pressable, Share, StyleSheet, Switch, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { whileBusy } from '../lib/busy';
import { useDecks } from '../lib/DecksContext';
import * as haptics from '../lib/haptics';
import { askName } from '../lib/names';
import { clearNotifications, startNotifications, wantNotifications } from '../lib/online/notify';
import {
  changeRules,
  closeToNew,
  endOnline,
  endTurn,
  isGuestTable,
  joinOnline,
  leaveOnline,
  openOnline,
  playerName,
  playersInOrder,
  putAway,
  removePlayer,
  seatsTaken,
  setUsername,
  setOnlineDecks,
  startOnline,
  takeTurnBack,
  tidyOnline,
  useOnline,
  username,
  whoseTurn,
} from '../lib/online/room';
import type { OnlineState } from '../lib/online/room';
import type { SandboxTable } from '../lib/sandbox';
import { useSandbox } from '../lib/sandboxStore';
import { colors } from '../theme';
import { seatColor } from './OnlineMarks';
import { Text } from './Text';

/** Keeps online tables able to reach the app's decks. Draws nothing. */
export function OnlineBridge() {
  const { decks } = useDecks();
  useEffect(() => setOnlineDecks({ decks }), [decks]);
  // Once, as the app opens (after the decks are known, just above).
  useEffect(() => tidyOnline(), []);
  useEffect(
    () =>
      startNotifications((id) => {
        // (Once the app's ready, if it's only just been opened.)
        setTimeout(() => {
          if (router.canDismiss()) router.dismissAll();
          router.push({ pathname: '/sandbox/[id]', params: { id } });
        }, 600);
      }),
    [],
  );
  return null;
}

/**
 * Over an online table: something to say, or why it can't be played (yet). Keeps it in step while it's shown. While
 * others' moves are `replaying`, there's nothing in it to tap.
 */
export function OnlineStatus({ id, replaying }: { id: string; replaying: boolean }) {
  const online = useOnline(id);
  const table = useSandbox(id);
  const insets = useSafeAreaInsets();
  const room = online?.room;
  useEffect(() => (room ? openOnline(id) : undefined), [id, room]);
  // A player who hasn't said what they're called is asked, once it's connected.
  const unnamed = !!online && online.status === 'online' && !online.closed && !username();
  useEffect(() => {
    if (unnamed) changeUsername();
  }, [unnamed]);
  // Taking turns, they're told when it's theirs, if they like.
  const turns = !!online && online.status === 'online' && !online.closed && !replaying && !unnamed && !!table?.rules?.turns;
  useEffect(() => {
    if (turns) void wantNotifications();
  }, [turns]);
  // Looking at it, they needn't be.
  useEffect(() => {
    if (!room) return;
    void clearNotifications(room);
    const back = AppState.addEventListener('change', (s) => s === 'active' && void clearNotifications(room));
    return () => back.remove();
  }, [room]);
  if (!online) return null;
  const connecting = online.status === 'connecting';
  const text = online.closed ?? online.notice ?? (connecting ? 'Connecting…' : null);
  const myTurn = !connecting && !replaying && !online.closed && !!table && whoseTurn(online, table) === online.seat;
  // (Ended by mistake: till someone else does something.)
  const canTakeBack = !!online.endedTurn && !myTurn && !connecting && !replaying && !online.closed && !!table?.rules?.turns;
  if (!text && !myTurn && !canTakeBack) return null;
  return (
    // Till it's caught up, it takes every touch (but not the top bar's, which is over it).
    <View style={[StyleSheet.absoluteFill, connecting && styles.wait]} pointerEvents={connecting ? 'auto' : 'box-none'}>
      <View style={[styles.row, { top: insets.top + 50 }]} pointerEvents="box-none">
        {text ? (
          <View style={styles.pill} pointerEvents="none">
            {connecting && !online.notice && !online.closed ? <ActivityIndicator color={colors.accent} size="small" /> : null}
            <Text style={styles.text}>{text}</Text>
          </View>
        ) : null}
        {online.closed ? (
          <Pressable
            style={({ pressed }) => [styles.pill, styles.button, pressed && styles.pressed]}
            hitSlop={8}
            onPress={() => leaveScreen(id, () => putAway(id))}
            accessibilityRole="button">
            <Text style={[styles.text, styles.buttonText]}>{isGuestTable(id) ? 'Remove table' : 'Done'}</Text>
          </Pressable>
        ) : null}
        {myTurn ? (
          <Pressable style={({ pressed }) => [styles.pill, styles.button, pressed && styles.pressed]} hitSlop={8} onPress={() => endTurn(id)} accessibilityRole="button">
            <Text style={[styles.text, styles.buttonText]}>End turn</Text>
          </Pressable>
        ) : null}
        {canTakeBack ? (
          <Pressable style={({ pressed }) => [styles.pill, pressed && styles.pressed]} hitSlop={8} onPress={() => takeTurnBack(id)} accessibilityRole="button">
            <Text style={[styles.text, { color: colors.accent }]}>Take turn back</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

/** Asks what the player's called, on every online table. */
export const changeUsername = (then?: () => void) =>
  askName('Your name', username(), (name) => {
    setUsername(name);
    then?.();
  });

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
  const name = (seat: number) => playerName(table, seat);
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

/** An invite to a table: a link that opens the app there (see app/join), and its code. */
const inviteTo = (code: string) => `Join my Shufflevale Online table: shufflevale-online://join/${code}\n\nTable code: ${code}`;
const share = (code: string) => void Share.share({ message: inviteTo(code) });

/** At the top of an online table's menu: its code, and sharing it. */
function OnlineCode({ code }: { code: string }) {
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

/** At the top of an online table's menu: its code, and who's playing, each with the color their moves are marked in. */
export function OnlineHeader({ online, table }: { online: OnlineState; table: SandboxTable }) {
  return (
    <View style={styles.header}>
      <OnlineCode code={online.code} />
      <View style={styles.settings}>
        {playersInOrder(online, table).map((seat) => (
          <View key={seat} style={[styles.player, online.here && seat !== online.seat && !online.here.includes(seat) && styles.away]}>
            <View style={[styles.playerDot, { backgroundColor: seatColor(seat) }]} />
            <Text style={styles.settingText} numberOfLines={1}>
              {playerName(table, seat)}
            </Text>
            <Text style={styles.codeLabel}>{[
                ...(seat === online.seat ? ['You'] : online.here && !online.here.includes(seat) ? ['Away'] : []),
                ...(seat === 0 ? ['Host'] : []),
                ...(whoseTurn(online, table) === seat ? ['Taking a turn'] : []),
              ].join(' · ')}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

/** Other players, to choose whose last moves to play back. */
export function ReplayPlayers({ online, table, onPick }: { online: OnlineState; table: SandboxTable; onPick: (seat: number) => void }) {
  return (
    <View style={styles.settings}>
      {playersInOrder(online, table)
        .filter((seat) => seat !== online.seat)
        .map((seat) => (
          <Pressable key={seat} style={({ pressed }) => [styles.player, styles.tall, pressed && styles.pressed]} onPress={() => onPick(seat)} accessibilityRole="button">
            <View style={[styles.playerDot, { backgroundColor: seatColor(seat) }]} />
            <Text style={styles.settingText} numberOfLines={1}>
              {playerName(table, seat)}
            </Text>
          </Pressable>
        ))}
    </View>
  );
}

/**
 * An online table's settings (see OnlineRules), as switches. Guests see them, but only the host (and those the host
 * lets) can change them; only the host says who those are.
 */
export function OnlineSettings({ id, table, seat, canChange }: { id: string; table: SandboxTable; seat: number; canChange: boolean }) {
  const onChange = (change: NonNullable<SandboxTable['rules']>) => changeRules(id, change);
  const rules = table.rules ?? {};
  const host = !isGuestTable(id);
  const online = useOnline(id);
  const order = online ? playersInOrder(online, table) : [];
  /** A player's turn, one sooner or later. */
  const moveTurn = (i: number, by: number) => {
    const next = [...order];
    next.splice(i + by, 0, ...next.splice(i, 1));
    onChange({ order: next });
    haptics.tick();
  };
  const arrow = (i: number, by: -1 | 1) => {
    const off = !canChange || i + by < 0 || i + by >= order.length;
    return (
      <Pressable
        style={({ pressed }) => [styles.arrow, pressed && styles.pressed, off && styles.off]}
        disabled={off}
        onPress={() => moveTurn(i, by)}
        accessibilityRole="button"
        accessibilityLabel={`${playerName(table, order[i])} ${by < 0 ? 'sooner' : 'later'}`}>
        <SymbolView name={by < 0 ? { ios: 'chevron.up', android: 'expand_less', web: 'expand_less' } : { ios: 'chevron.down', android: 'expand_more', web: 'expand_more' }} size={16} weight="semibold" tintColor={colors.text} />
      </Pressable>
    );
  };
  const [guests, setGuests] = useState<number[]>([]);
  useEffect(() => {
    if (!host) return;
    let over = false;
    seatsTaken(id).then(
      (taken) => !over && setGuests(taken.filter((s) => s !== seat)),
      (e) => console.warn('Could not get players', e),
    );
    return () => {
      over = true;
    };
  }, [id, host, seat]);
  const row = (label: string, value: boolean, set: (on: boolean) => void) => (
    <View key={label} style={styles.setting}>
      <Text style={styles.settingText}>{label}</Text>
      <Switch
        value={value}
        disabled={!canChange}
        onValueChange={(on) => {
          set(on);
          haptics.tick();
        }}
        trackColor={{ true: colors.accent, false: undefined }}
        accessibilityLabel={label}
      />
    </View>
  );
  const group = (title: string, rows: React.ReactNode) => (
    <View>
      <Text style={styles.settingTitle}>{title}</Text>
      <View style={styles.settings}>{rows}</View>
    </View>
  );
  const setClosed = (closed: boolean) => {
    onChange({ closed });
    closeToNew(id, closed).catch((e) => {
      console.warn('Could not close', e);
      onChange({ closed: !closed });
      Alert.alert('Couldn’t change that', 'Please try again in a moment.');
    });
  };
  return (
    <View style={styles.settingGroups}>
      {group('Hands', [
        row('Hands', !rules.handsOff, (on) => onChange({ handsOff: !on })),
        ...(rules.handsOff
          ? []
          : [
              row('Everyone sees all hands', !!rules.handsVisible, (on) => onChange({ handsVisible: on })),
              row('Everyone can use all hands', !!rules.handsOpen, (on) => onChange({ handsOpen: on })),
            ]),
      ])}
      {group('Guests can', [
        row('Search decks', !rules.noSearch, (on) => onChange({ noSearch: !on })),
        row('Add and remove items', !rules.noAdd, (on) => onChange({ noAdd: !on })),
        row('Peek at cards', !rules.noPeek, (on) => onChange({ noPeek: !on })),
        row('Unlock items', !rules.noUnlock, (on) => onChange({ noUnlock: !on })),
        row('Edit locked items', !rules.noEditLocked, (on) => onChange({ noEditLocked: !on })),
        row('Clear the table', !!rules.clear, (on) => onChange({ clear: on })),
      ])}
      {group('Players', [
        row('Take turns', !!rules.turns, (on) => onChange({ turns: on })),
        row('Let new players join', !rules.closed, (on) => setClosed(!on)),
        ...guests.map((s) =>
          row(`Give ${playerName(table, s)} host controls`, !!rules.hosts?.includes(s), (on) =>
            onChange({ hosts: [...(rules.hosts ?? []).filter((x) => x !== s), ...(on ? [s] : [])] }),
          ),
        ),
      ])}
      {rules.turns && order.length > 1
        ? group(
            'Turn order',
            order.map((s, i) => (
              <View key={s} style={styles.setting}>
                <View style={[styles.playerDot, { backgroundColor: seatColor(s) }]} />
                <Text style={styles.settingText} numberOfLines={1}>
                  {playerName(table, s)}
                </Text>
                {arrow(i, -1)}
                {arrow(i, 1)}
              </View>
            )),
          )
        : null}
      {canChange ? null : <Text style={styles.settingTitle}>Only the host can change these</Text>}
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
  if (!username()) return changeUsername(() => void playOnline(table));
  try {
    shareCode(await whileBusy('Putting this table online')(() => startOnline(table)));
  } catch (e) {
    console.warn('Could not start online', e);
    Alert.alert('Couldn’t go online', 'Please try again in a moment.');
  }
}

/** Asks for a table's code, and joins it. */
export function askToJoin() {
  if (!username()) return changeUsername(askToJoin);
  askName('Table code', '', (code) => void joinTable(code));
}

/** Joins a table by its code, and goes to it. */
export async function joinTable(code: string) {
  if (!username()) return changeUsername(() => void joinTable(code));
  try {
    const got = await whileBusy('Joining')(() => joinOnline(code));
    if (got === 'none') Alert.alert('No table with that code');
    else if (got === 'full') Alert.alert('That table is full');
    else if (got === 'removed') Alert.alert('You were removed from that table');
    else if (got === 'closed') Alert.alert('That table isn’t taking new players');
    else router.push({ pathname: '/sandbox/[id]', params: { id: got.id } });
  } catch (e) {
    console.warn('Could not join', e);
    Alert.alert('Couldn’t join', 'Please try again in a moment.');
  }
}

const styles = StyleSheet.create({
  wait: { backgroundColor: 'rgba(0,0,0,0.35)' },
  row: { position: 'absolute', alignSelf: 'center', flexDirection: 'row', gap: 8 },
  button: { backgroundColor: colors.accent },
  buttonText: { color: colors.accentText },
  pressed: { opacity: 0.7 },
  codeBox: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: colors.surfaceRaised, borderRadius: 10, paddingVertical: 10, paddingLeft: 16, paddingRight: 10 },
  codeLabel: { color: colors.textMuted, fontSize: 12 },
  header: { gap: 10 },
  player: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 38 },
  tall: { minHeight: 50 },
  away: { opacity: 0.45 },
  playerDot: { width: 14, height: 14, borderRadius: 7 },
  settingGroups: { gap: 14 },
  settingTitle: { color: colors.textMuted, fontSize: 13, fontWeight: '600', marginLeft: 4, marginBottom: 6 },
  settings: { backgroundColor: colors.surfaceRaised, borderRadius: 10, paddingHorizontal: 14 },
  setting: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, minHeight: 46 },
  arrow: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  off: { opacity: 0.25 },
  settingText: { color: colors.text, fontSize: 16, flex: 1 },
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
