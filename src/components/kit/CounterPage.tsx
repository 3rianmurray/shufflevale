import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import * as haptics from '../../lib/haptics';
import { newId } from '../../lib/id';
import { MAX_COUNTERS } from '../../lib/kit';
import { askName } from '../../lib/names';
import { playSound } from '../../lib/sounds';
import { colors } from '../../theme';
import { Button } from '../Button';
import { Text } from '../Text';
import { parts } from './parts';
import type { ToolProps } from './ToolPage';

/** Counters (life, points, money): − and + on each, its name tapped to change it. */
export function CounterPage({ tool, change }: ToolProps<'counters'>) {
  const bump = (id: string, by: number) => {
    playSound('counterClick');
    haptics.tick();
    change({ ...tool, counters: tool.counters.map((c) => (c.id === id ? { ...c, value: c.value + by } : c)) });
  };
  return (
    <>
      <ScrollView style={parts.area} contentContainerStyle={styles.list}>
        {tool.counters.map((c) => (
          <View key={c.id} style={[parts.panel, parts.controls, styles.counter]}>
            <Pressable
              onPress={() => askName('Counter name', c.name, (name) => change({ ...tool, counters: tool.counters.map((x) => (x.id === c.id ? { ...x, name } : x)) }))}
              accessibilityRole="button"
              accessibilityLabel={`${c.name}, rename`}>
              <Text style={parts.hint} numberOfLines={1}>
                {c.name}
              </Text>
            </Pressable>
            <View style={styles.line}>
              <Pressable onPress={() => bump(c.id, -1)} accessibilityRole="button" accessibilityLabel={`${c.name} down`} style={styles.round}>
                <Text style={styles.sign}>−</Text>
              </Pressable>
              <Text style={styles.value} numberOfLines={1} adjustsFontSizeToFit>
                {c.value}
              </Text>
              <Pressable onPress={() => bump(c.id, 1)} accessibilityRole="button" accessibilityLabel={`${c.name} up`} style={styles.round}>
                <Text style={styles.sign}>+</Text>
              </Pressable>
            </View>
          </View>
        ))}
      </ScrollView>
      <View style={[parts.controls, parts.row]}>
        <Button
          label="Remove"
          disabled={!tool.counters.length}
          style={parts.grow}
          onPress={() => change({ ...tool, counters: tool.counters.slice(0, -1) })}
        />
        <Button
          label="Add counter"
          variant="primary"
          disabled={tool.counters.length >= MAX_COUNTERS}
          style={parts.wide}
          onPress={() => change({ ...tool, counters: [...tool.counters, { id: newId(), name: `Counter ${tool.counters.length + 1}`, value: 0 }] })}
        />
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  list: { flexGrow: 1, justifyContent: 'center', gap: 10 },
  counter: { paddingVertical: 10, paddingHorizontal: 14 },
  line: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  round: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surfaceRaised },
  sign: { color: colors.text, fontSize: 30, fontWeight: '600' },
  value: { flex: 1, color: colors.text, fontSize: 48, fontWeight: '700', textAlign: 'center' },
});
