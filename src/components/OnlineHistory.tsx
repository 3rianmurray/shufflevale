// An online table's history (the replay button held): each move in words, newest first. A tap plays that one back.

import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import * as haptics from '../lib/haptics';
import { ago, historyOf } from '../lib/online/history';
import type { Entry } from '../lib/online/history';
import { historyOnline, playerName } from '../lib/online/room';
import type { SandboxCard, SandboxTable } from '../lib/sandbox';
import { colors } from '../theme';
import { seatColor } from './OnlineMarks';
import { Text } from './Text';

/** No more lines than this: further back than anyone will look. */
const MOST = 100;

export function OnlineHistory({
  id,
  table,
  seat,
  cardName,
  onPick,
}: {
  id: string;
  table: SandboxTable;
  seat: number;
  cardName: (card: SandboxCard) => string | undefined;
  onPick: (entry: Entry) => void;
}) {
  const [found, setFound] = useState<{ entries: Entry[]; now: number } | 'failed' | null>(null);
  useEffect(() => {
    let gone = false;
    historyOnline(id)
      .then((h) => {
        if (gone) return;
        if (!h) return setFound('failed');
        const entries = historyOf(h.table, h.now, h.moves, { me: seat, name: (s) => playerName(h.table, s), cardName });
        setFound({ entries: entries.slice(0, MOST), now: Date.now() });
      })
      .catch((e) => {
        console.warn('Could not load the history', e);
        if (!gone) setFound('failed');
      });
    return () => {
      gone = true;
    };
    // (As it was when opened; not again with every redraw of the table.)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  if (!found) return <ActivityIndicator color={colors.text} style={styles.waiting} />;
  if (found === 'failed') return <Text style={styles.none}>Couldn’t load the history</Text>;
  if (!found.entries.length) return <Text style={styles.none}>No moves yet</Text>;
  return (
    <View style={styles.list}>
      {found.entries.map((e) => (
        <Pressable
          key={e.from}
          style={({ pressed }) => [styles.row, pressed && styles.pressed]}
          onPress={() => {
            haptics.tick();
            onPick(e);
          }}
          accessibilityRole="button">
          <View style={[styles.dot, { backgroundColor: seatColor(e.seat) }]} />
          <View style={styles.words}>
            <Text style={styles.what}>
              <Text style={styles.who}>{e.seat === seat ? 'You' : playerName(table, e.seat)}</Text> {e.text}
            </Text>
            {e.at !== undefined ? <Text style={styles.when}>{ago(e.at, found.now)}</Text> : null}
          </View>
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  waiting: { paddingVertical: 24 },
  none: { color: colors.textMuted, fontSize: 15, textAlign: 'center', paddingVertical: 20 },
  list: { gap: 6 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 12, backgroundColor: colors.surfaceRaised },
  pressed: { opacity: 0.6 },
  dot: { width: 12, height: 12, borderRadius: 6 },
  words: { flex: 1 },
  what: { color: colors.text, fontSize: 15 },
  who: { color: colors.text, fontSize: 15, fontWeight: '700' },
  when: { color: colors.textMuted, fontSize: 12, marginTop: 1 },
});
