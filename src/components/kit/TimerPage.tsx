import { useEffect, useRef, useState } from 'react';
import { Alert, Platform, Pressable, StyleSheet, View } from 'react-native';

import * as haptics from '../../lib/haptics';
import { parseTime, pauseTimer, setTimer, startTimer, timeLeft } from '../../lib/kit';
import { askName } from '../../lib/names';
import { timerText } from '../../lib/sandbox';
import { playSound } from '../../lib/sounds';
import { colors } from '../../theme';
import { Button } from '../Button';
import { Text } from '../Text';
import { parts } from './parts';
import type { ToolProps } from './ToolPage';

/** A countdown. It keeps going while another page is on screen, and rings when it's done. */
export function TimerPage({ tool, set }: ToolProps<'timer'>) {
  const [now, setNow] = useState(() => Date.now());
  const running = tool.endsAt !== undefined;
  const left = timeLeft(tool, now);

  const latest = useRef({ tool, set });
  useEffect(() => {
    latest.current = { tool, set };
  });
  useEffect(() => {
    if (tool.endsAt === undefined) return;
    const ends = tool.endsAt;
    const tick = setInterval(() => {
      const time = Date.now();
      setNow(time);
      if (time < ends) return;
      clearInterval(tick);
      // Only as it runs out, not for one that ran out while the kit was closed.
      if (time - ends < 1500) {
        playSound('timerEnd');
        haptics.success();
      }
      const t = latest.current.tool;
      latest.current.set({ id: t.id, kind: 'timer', seconds: t.seconds, left: 0 });
    }, 200);
    return () => clearInterval(tick);
  }, [tool.endsAt]);

  const toggle = () => {
    const time = Date.now();
    setNow(time);
    haptics.tick();
    if (running) return set(pauseTimer(tool, time));
    playSound('timerStart');
    set(startTimer(tool, time));
  };
  /** Changing how long it's for, which starts it over. */
  const add = (secs: number) => {
    haptics.tick();
    set(setTimer(tool, tool.seconds + secs));
  };

  /** Typing an exact time, which starts it over. */
  const type = () => {
    const done = (text?: string) => {
      const secs = parseTime(text ?? '');
      if (secs !== null) set(setTimer(tool, secs));
    };
    const title = 'Set time (min:sec)';
    // (A number pad, with its colon, on iOS.)
    if (Platform.OS === 'ios') Alert.prompt(title, undefined, done, 'plain-text', timerText(tool.seconds), 'numbers-and-punctuation');
    else askName(title, timerText(tool.seconds), done);
  };

  return (
    <>
      <View style={parts.middle}>
        <Pressable onPress={type} accessibilityRole="button" accessibilityLabel={`${timerText(left)}, set the time`}>
          <Text allowFontScaling={false} style={[styles.time, left === 0 && { color: colors.accent }]} accessibilityLiveRegion="polite">
            {timerText(left)}
          </Text>
        </Pressable>
        <Text style={parts.hint}>Tap the time to set it</Text>
      </View>
      <View style={parts.controls}>
        <View style={parts.row}>
          <Button label="−1 min" style={parts.grow} disabled={running} onPress={() => add(-60)} />
          <Button label="−10 sec" style={parts.grow} disabled={running} onPress={() => add(-10)} />
          <Button label="+10 sec" style={parts.grow} disabled={running} onPress={() => add(10)} />
          <Button label="+1 min" style={parts.grow} disabled={running} onPress={() => add(60)} />
        </View>
        <View style={parts.row}>
          <Button label="Reset" style={parts.grow} onPress={() => set(setTimer(tool, tool.seconds))} />
          <Button label={running ? 'Pause' : 'Start'} variant="primary" style={parts.wide} onPress={toggle} />
        </View>
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  time: { color: colors.text, fontSize: 96, fontWeight: '700', fontVariant: ['tabular-nums'] },
});
