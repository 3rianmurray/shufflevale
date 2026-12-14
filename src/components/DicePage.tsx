import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import * as haptics from '../lib/haptics';
import { newId } from '../lib/id';
import { addDie, diceGrid, diceTotal, KIT_DIE_SIDES, MAX_KIT_DICE, removeDie, rollKit, toggleHold } from '../lib/kit';
import { playSound } from '../lib/sounds';
import type { DicePage as Page } from '../lib/types';
import { colors } from '../theme';
import { Button } from './Button';
import type { TableControls } from './TableTopBar';
import { Dice3DContext, TablePieceView } from './TablePieceView';
import { Text } from './Text';

/** How many changes can be undone. */
const UNDO_STEPS = 30;

/**
 * A kit's page of dice: Roll throws them all, a tap on a die holds it (rolling leaves it), and dice of any kind are
 * added and taken away underneath.
 */
export function DicePage({
  page,
  onChange,
  active,
  onControls,
  onOpenMenu,
}: {
  page: Page;
  onChange: (page: Page) => void;
  /** Whether it's the page on screen: only that one reports to the top bar. */
  active: boolean;
  onControls: (controls: TableControls) => void;
  onOpenMenu: () => void;
}) {
  const insets = useSafeAreaInsets();
  const [area, setArea] = useState({ width: 0, height: 0 });
  const [history, setHistory] = useState<Page[]>([]);
  /** Each die's latest throw: which one, and where it set off from. */
  const [rolls, setRolls] = useState<Record<string, { key: number; dx: number; dy: number }>>({});

  const change = (next: Page) => {
    if (next === page) return;
    setHistory((all) => [...all.slice(1 - UNDO_STEPS), page]);
    onChange(next);
  };

  // The top bar's buttons act on the page as it is when pressed.
  const latest = useRef({ history, onChange, onOpenMenu });
  useEffect(() => {
    latest.current = { history, onChange, onOpenMenu };
  });
  const canUndo = history.length > 0;
  useEffect(() => {
    if (!active) return;
    onControls({
      title: '',
      canUndo,
      busy: false,
      undo: () => {
        const last = latest.current.history.at(-1);
        if (!last) return;
        haptics.tick();
        setHistory((all) => all.slice(0, -1));
        latest.current.onChange(last);
      },
      openMenu: () => latest.current.onOpenMenu(),
    });
  }, [active, canUndo, onControls]);

  const roll = () => {
    const thrown = page.dice.filter((d) => !d.held);
    if (!thrown.length) return;
    playSound(thrown.length === 1 ? 'dieRoll' : 'diceRoll');
    haptics.deal();
    setTimeout(haptics.tick, 280);
    setTimeout(haptics.tick, 500);
    setRolls((all) => ({
      ...all,
      ...Object.fromEntries(thrown.map((d) => [d.id, { key: (all[d.id]?.key ?? 0) + 1, dx: (Math.random() - 0.5) * 140, dy: 60 + Math.random() * 80 }])),
    }));
    change(rollKit(page));
  };

  const { size, at } = diceGrid(page.dice.length, area.width, area.height);
  const full = page.dice.length >= MAX_KIT_DICE;

  return (
    <View style={[styles.page, { paddingBottom: insets.bottom + 12, paddingLeft: 16 + insets.left, paddingRight: 16 + insets.right }]}>
      <Text style={styles.total} accessibilityLiveRegion="polite">
        {page.dice.length ? `Total ${diceTotal(page)}` : 'No dice'}
      </Text>
      <View style={styles.area} onLayout={(e) => setArea({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })}>
        <Dice3DContext.Provider value>
          {page.dice.map((d, i) => {
            const spot = at[i];
            if (!spot) return null;
            const thrown = rolls[d.id];
            return (
              <TablePieceView
                key={d.id}
                piece={{ id: d.id, kind: 'die', sides: d.sides, value: d.value, angle: d.angle, x: spot.x, y: spot.y, scale: size / 60 }}
                rollKey={thrown?.key}
                rollFrom={thrown && { dx: thrown.dx, dy: thrown.dy }}
                selected={d.held}
              />
            );
          })}
        </Dice3DContext.Provider>
        {page.dice.map((d, i) => {
          const spot = at[i];
          if (!spot) return null;
          return (
            <Pressable
              key={d.id}
              onPress={() => {
                haptics.tick();
                change(toggleHold(page, d.id));
              }}
              accessibilityRole="button"
              accessibilityLabel={`d${d.sides} showing ${d.value}${d.held ? ', held' : ''}`}
              accessibilityHint={d.held ? 'Lets it be rolled again.' : 'Holds it, so rolling leaves it.'}
              style={{ position: 'absolute', left: spot.x - size / 2, top: spot.y - size / 2, width: size, height: size }}
            />
          );
        })}
      </View>

      <Text style={styles.hint}>Tap a die to hold it</Text>
      {[KIT_DIE_SIDES.slice(0, 3), KIT_DIE_SIDES.slice(3)].map((row, i) => (
        <View key={i} style={styles.row}>
          {row.map((sides) => (
            <Button
              key={sides}
              label={`+ d${sides}`}
              disabled={full}
              style={styles.grow}
              onPress={() => {
                haptics.tick();
                change(addDie(page, newId(), sides));
              }}
            />
          ))}
        </View>
      ))}
      <View style={styles.row}>
        <Button
          label="Remove"
          disabled={!page.dice.length}
          style={styles.grow}
          onPress={() => {
            haptics.tick();
            change(removeDie(page));
          }}
        />
        <Button label="Roll" variant="primary" disabled={!page.dice.some((d) => !d.held)} style={styles.roll} onPress={roll} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, gap: 8 },
  total: { color: colors.text, fontSize: 28, fontWeight: '700', textAlign: 'center' },
  area: { flex: 1 },
  hint: { color: colors.textMuted, fontSize: 13, textAlign: 'center' },
  row: { flexDirection: 'row', gap: 8 },
  grow: { flex: 1 },
  roll: { flex: 2 },
});
