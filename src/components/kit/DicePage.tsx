import { useState } from 'react';
import { Pressable, View } from 'react-native';

import * as haptics from '../../lib/haptics';
import { newId } from '../../lib/id';
import { addDie, diceGrid, diceTotal, KIT_DIE_SIDES, MAX_KIT_DICE, removeDie, rollKit, toggleHold } from '../../lib/kit';
import { playSound } from '../../lib/sounds';
import { Button } from '../Button';
import { Dice3DContext, TablePieceView } from '../TablePieceView';
import { Text } from '../Text';
import { parts } from './parts';
import type { ToolProps } from './ToolPage';

/** Dice: Roll throws them all, a tap on a die holds it (rolling leaves it), and any kind is added or taken away. */
export function DicePage({ tool, change }: ToolProps<'dice'>) {
  const [area, setArea] = useState({ width: 0, height: 0 });
  /** Each die's latest throw: which one, and where it set off from. */
  const [rolls, setRolls] = useState<Record<string, { key: number; dx: number; dy: number }>>({});

  const roll = () => {
    const thrown = tool.dice.filter((d) => !d.held);
    if (!thrown.length) return;
    playSound(thrown.length === 1 ? 'dieRoll' : 'diceRoll');
    haptics.deal();
    setTimeout(haptics.tick, 280);
    setTimeout(haptics.tick, 500);
    setRolls((all) => ({
      ...all,
      ...Object.fromEntries(thrown.map((d) => [d.id, { key: (all[d.id]?.key ?? 0) + 1, dx: (Math.random() - 0.5) * 140, dy: 60 + Math.random() * 80 }])),
    }));
    change(rollKit(tool));
  };

  // Bigger dice where there's room for them (an iPad).
  // Kept in from the edges, however many there are.
  const wide = area.width > 600;
  const margin = wide ? 56 : 24;
  const grid = diceGrid(tool.dice.length, area.width - margin * 2, area.height - margin * 2, wide ? 180 : 120);
  const size = grid.size;
  const at = grid.at.map((p) => ({ x: p.x + margin, y: p.y + margin }));
  const full = tool.dice.length >= MAX_KIT_DICE;

  return (
    <>
      <Text style={[parts.big, parts.total]} accessibilityLiveRegion="polite">
        {tool.dice.length ? `Total ${diceTotal(tool)}` : 'No dice'}
      </Text>
      <View style={parts.area} onLayout={(e) => setArea({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })}>
        <Dice3DContext.Provider value>
          {tool.dice.map((d, i) => {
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
        {tool.dice.map((d, i) => {
          const spot = at[i];
          if (!spot) return null;
          return (
            <Pressable
              key={d.id}
              onPress={() => {
                haptics.tick();
                change(toggleHold(tool, d.id));
              }}
              accessibilityRole="button"
              accessibilityLabel={`d${d.sides} showing ${d.value}${d.held ? ', held' : ''}`}
              accessibilityHint={d.held ? 'Lets it be rolled again.' : 'Holds it, so rolling leaves it.'}
              style={{ position: 'absolute', left: spot.x - size / 2, top: spot.y - size / 2, width: size, height: size }}
            />
          );
        })}
      </View>

      <Text style={parts.hint}>Tap a die to hold it</Text>
      <View style={parts.controls}>
        {[KIT_DIE_SIDES.slice(0, 3), KIT_DIE_SIDES.slice(3)].map((row, i) => (
          <View key={i} style={parts.row}>
            {row.map((sides) => (
              <Button
                key={sides}
                label={`+ d${sides}`}
                disabled={full}
                style={parts.grow}
                onPress={() => {
                  haptics.tick();
                  change(addDie(tool, newId(), sides));
                }}
              />
            ))}
          </View>
        ))}
        <View style={parts.row}>
          <Button
            label="Remove"
            disabled={!tool.dice.length}
            style={parts.grow}
            onPress={() => {
              haptics.tick();
              change(removeDie(tool));
            }}
          />
          <Button label="Roll" variant="primary" disabled={!tool.dice.some((d) => !d.held)} style={parts.wide} onPress={roll} />
        </View>
      </View>
    </>
  );
}
