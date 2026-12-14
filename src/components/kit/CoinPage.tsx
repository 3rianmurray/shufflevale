import { BlurMask, Canvas, Circle, Group, useImage } from '@shopify/react-native-skia';
import { useEffect, useRef, useState } from 'react';
import { Pressable, View } from 'react-native';
import { useDerivedValue } from 'react-native-reanimated';

import * as haptics from '../../lib/haptics';
import { playSound } from '../../lib/sounds';
import { Button } from '../Button';
import { prefersReducedMotion } from '../CardView';
import { COIN_HEADS, COIN_TAILS, CoinBody, TILT, TOSS_MS, useCoinMotion } from '../coin';
import type { CoinMotion } from '../coin';
import { Text } from '../Text';
import { parts } from './parts';
import type { ToolProps } from './ToolPage';

/** The coin's radius at most: its size in the hand, not the screen's. */
const BIGGEST = 90;

/** The kit's coin, tossed up the page when flipped (see components/coin). */
export function CoinPage({ tool, change }: ToolProps<'coin'>) {
  const [area, setArea] = useState({ width: 0, height: 0 });
  const [flying, setFlying] = useState(false);
  /** Counts the flips: each tosses the coin. */
  const [tosses, setTosses] = useState(0);
  const motion = useCoinMotion(tool.value, tosses);

  const landing = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(landing.current), []);

  const flip = () => {
    if (flying) return;
    playSound('coinFlip');
    haptics.deal();
    setTosses((n) => n + 1);
    change({ ...tool, value: Math.random() < 0.5 ? 1 : 2 });
    if (prefersReducedMotion()) return;
    setFlying(true);
    landing.current = setTimeout(() => {
      setFlying(false);
      haptics.tick();
    }, TOSS_MS);
  };

  const r = Math.min(BIGGEST, Math.min(area.width, area.height) * 0.26);

  return (
    <>
      <Text style={parts.big} accessibilityLiveRegion="polite">
        {flying ? ' ' : tool.value === 1 ? 'Heads' : 'Tails'}
      </Text>
      <Pressable
        style={parts.area}
        onPress={flip}
        accessibilityRole="button"
        accessibilityLabel="Flip the coin"
        onLayout={(e) => setArea({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })}>
        {r > 0 ? <Tossed r={r} cx={area.width / 2} cy={area.height / 2} width={area.width} height={area.height} motion={motion} /> : null}
      </Pressable>
      <View style={parts.controls}>
        <Button label="Flip" variant="primary" onPress={flip} />
      </View>
    </>
  );
}

function Tossed({ r, cx, cy, width, height, motion }: { r: number; cx: number; cy: number; width: number; height: number; motion: CoinMotion }) {
  const heads = useImage(COIN_HEADS);
  const tails = useImage(COIN_TAILS);
  const { time } = motion;
  // It rises as it's thrown, coming a little closer, and its shadow draws in under it.
  const rise = useDerivedValue(() => {
    const air = Math.sin(Math.PI * time.value);
    return [{ translateX: cx }, { translateY: cy - air * r * 1.5 }, { scale: 1 + air * 0.18 }, { translateX: -cx }, { translateY: -cy }];
  });
  const shadow = useDerivedValue(() => {
    const air = Math.sin(Math.PI * time.value);
    return [{ translateX: cx + r * 0.08 }, { translateY: cy + r * 0.3 }, { scale: 1 - air * 0.35 }, { scaleY: TILT }];
  });
  const faint = useDerivedValue(() => 0.5 - Math.sin(Math.PI * time.value) * 0.3);
  return (
    <Canvas style={{ width, height }} pointerEvents="none">
      <Group transform={shadow} opacity={faint}>
        <Circle cx={0} cy={0} r={r} color="#000">
          <BlurMask blur={r * 0.12} style="normal" />
        </Circle>
      </Group>
      <Group transform={rise}>
        <CoinBody r={r} cx={cx} cy={cy} motion={motion} heads={{ art: heads }} tails={{ art: tails }} />
      </Group>
    </Canvas>
  );
}
