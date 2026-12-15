import { useRef } from 'react';
import { Alert, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { addPlayer, addRound, MAX_PLAYERS, removePlayer, removeRound, scoreTotals, setScore } from '../../lib/kit';
import { askName } from '../../lib/names';
import { colors } from '../../theme';
import { Button } from '../Button';
import { Text } from '../Text';
import { parts } from './parts';
import type { ToolProps } from './ToolPage';

/** A score sheet: a column a player, a row a round, totals underneath. Tap a name or a score to change it. */
export function ScorePage({ tool, change }: ToolProps<'score'>) {
  const rounds = useRef<ScrollView>(null);
  const added = useRef(false);
  const enter = (round: number, player: number) => {
    const done = (text?: string) => {
      const value = Number.parseInt((text ?? '').trim().replace('−', '-'), 10);
      if (Number.isFinite(value)) change(setScore(tool, round, player, value));
    };
    const title = `${tool.players[player]}, round ${round + 1}`;
    const now = String(tool.rounds[round][player] || '');
    // (A number pad, with its minus sign, on iOS.)
    if (Platform.OS === 'ios') Alert.prompt(title, undefined, done, 'plain-text', now, 'numbers-and-punctuation');
    else askName(title, now, done);
  };
  return (
    <>
      {/* The sheet sits in the middle of the page, growing both ways as rounds are added. */}
      <View style={styles.middle}>
      <View style={[parts.panel, styles.sheet]}>
        <View style={styles.line}>
          <Text style={styles.corner}> </Text>
          {tool.players.map((name, p) => (
            <Pressable
              key={p}
              style={styles.cell}
              accessibilityRole="button"
              accessibilityLabel={`${name}, rename`}
              onPress={() => askName('Player’s name', name, (named) => change({ ...tool, players: tool.players.map((n, i) => (i === p ? named : n)) }))}>
              <Text style={styles.name} numberOfLines={1}>
                {name}
              </Text>
            </Pressable>
          ))}
        </View>
        <ScrollView
          ref={rounds}
          style={styles.rounds}
          // A round just added is shown, however far down it is.
          onContentSizeChange={() => {
            if (added.current) rounds.current?.scrollToEnd({ animated: true });
            added.current = false;
          }}>
          {tool.rounds.map((scores, r) => (
            <View key={r} style={styles.line}>
              <Text style={styles.corner}>{r + 1}</Text>
              {scores.map((score, p) => (
                <Pressable
                  key={p}
                  style={styles.cell}
                  accessibilityRole="button"
                  accessibilityLabel={`${tool.players[p]}, round ${r + 1}: ${score}`}
                  onPress={() => enter(r, p)}>
                  <Text style={styles.score} numberOfLines={1}>
                    {score}
                  </Text>
                </Pressable>
              ))}
            </View>
          ))}
        </ScrollView>
        <View style={[styles.line, styles.totals]}>
          <Text style={styles.corner}> </Text>
          {scoreTotals(tool).map((total, p) => (
            <Text key={p} style={[styles.cell, styles.total]} numberOfLines={1} adjustsFontSizeToFit>
              {total}
            </Text>
          ))}
        </View>
      </View>
      </View>
      <View style={parts.controls}>
        <View style={parts.row}>
          <Button label="− Player" style={parts.grow} disabled={tool.players.length <= 1} onPress={() => change(removePlayer(tool))} />
          <Button label="+ Player" style={parts.grow} disabled={tool.players.length >= MAX_PLAYERS} onPress={() => change(addPlayer(tool))} />
        </View>
        <View style={parts.row}>
          <Button label="− Round" style={parts.grow} disabled={tool.rounds.length <= 1} onPress={() => change(removeRound(tool))} />
          <Button label="+ Round" variant="primary" style={parts.grow} onPress={() => {
              added.current = true;
              change(addRound(tool));
            }} />
        </View>
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  middle: { flex: 1, justifyContent: 'center', paddingVertical: 16 },
  sheet: { flexShrink: 1, width: '100%', maxWidth: 640, alignSelf: 'center', paddingVertical: 6, paddingHorizontal: 8 },
  rounds: { flexGrow: 0, flexShrink: 1 },
  line: { flexDirection: 'row', alignItems: 'center' },
  corner: { width: 28, color: colors.textMuted, textAlign: 'center' },
  cell: { flex: 1, minHeight: 40, alignItems: 'center', justifyContent: 'center', textAlign: 'center' },
  name: { color: colors.accent, fontWeight: '600' },
  score: { color: colors.text, fontSize: 20 },
  totals: { borderTopWidth: 1, borderColor: 'rgba(255,255,255,0.3)' },
  total: { color: colors.text, fontSize: 24, fontWeight: '700', lineHeight: 40 },
});
