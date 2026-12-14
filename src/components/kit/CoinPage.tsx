import { BlurMask, Canvas, Circle, FilterMode, Group, Image as SkImage, MipmapMode, Skia, useImage } from '@shopify/react-native-skia';
import type { SkImage as SkiaImage } from '@shopify/react-native-skia';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, View } from 'react-native';
import { Easing, useDerivedValue, useSharedValue, withTiming } from 'react-native-reanimated';
import type { SharedValue } from 'react-native-reanimated';

import * as haptics from '../../lib/haptics';
import { playSound } from '../../lib/sounds';
import { Button } from '../Button';
import { prefersReducedMotion } from '../CardView';
import { Text } from '../Text';
import { parts } from './parts';
import type { ToolProps } from './ToolPage';

/** How long a toss takes (it lands as its sound does), and how many times the coin turns over in it. */
const TOSS_MS = 700;
const TURNS = 3;
/** The coin's radius at most: its size in the hand, not the screen's. */
const BIGGEST = 90;
/** How much of its face shows lying flat: it's seen from a little above, so its edge shows too. */
const TILT = 0.88;
/** How thick it is, for its radius, and how many slices draw that edge (alternating, as a milled edge does). */
const THICK = 0.17;
const SLICES = 16;
/** The coin's art, the same as on a table. */
const HEADS = require('../../../assets/pieces/coin-heads.png');
const TAILS = require('../../../assets/pieces/coin-tails.png');
const SMOOTH = { filter: FilterMode.Linear, mipmap: MipmapMode.Linear };

/** A coin seen from a little above, with a milled edge, that tumbles through the air when flipped. */
export function CoinPage({ tool, change }: ToolProps<'coin'>) {
  const [area, setArea] = useState({ width: 0, height: 0 });
  const [flying, setFlying] = useState(false);
  /** How far it's turned over (heads up at whole turns, tails at halves), and how far through a toss it is. */
  const turn = useSharedValue(tool.value === 1 ? 0 : Math.PI);
  const toss = useSharedValue(1);
  /** The side it was last thrown to: any other change (an undo) just turns it over. */
  const thrown = useRef(tool.value);
  useEffect(() => {
    if (thrown.current === tool.value) return;
    thrown.current = tool.value;
    turn.set(tool.value === 1 ? 0 : Math.PI);
    toss.set(1);
  }, [tool.value, turn, toss]);

  const landing = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(landing.current), []);

  const flip = () => {
    if (flying) return;
    const value = Math.random() < 0.5 ? 1 : 2;
    thrown.current = value;
    playSound('coinFlip');
    haptics.deal();
    if (prefersReducedMotion()) {
      turn.set(value === 1 ? 0 : Math.PI);
    } else {
      // Whole turns, and half of one more if it lands the other way up.
      const from = tool.value === 1 ? 0 : Math.PI;
      turn.set(from);
      turn.set(withTiming(from + TURNS * 2 * Math.PI + (value === tool.value ? 0 : Math.PI), { duration: TOSS_MS, easing: Easing.out(Easing.quad) }));
      toss.set(0);
      toss.set(withTiming(1, { duration: TOSS_MS, easing: Easing.linear }));
      setFlying(true);
      landing.current = setTimeout(() => {
        setFlying(false);
        haptics.tick();
      }, TOSS_MS);
    }
    change({ ...tool, value });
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
        {r > 0 ? <Coin r={r} cx={area.width / 2} cy={area.height / 2} width={area.width} height={area.height} turn={turn} toss={toss} /> : null}
      </Pressable>
      <View style={parts.controls}>
        <Button label="Flip" variant="primary" onPress={flip} />
      </View>
    </>
  );
}

function Coin({
  r,
  cx,
  cy,
  width,
  height,
  turn,
  toss,
}: {
  r: number;
  cx: number;
  cy: number;
  width: number;
  height: number;
  turn: SharedValue<number>;
  toss: SharedValue<number>;
}) {
  const headsArt = useImage(HEADS);
  const tailsArt = useImage(TAILS);
  // Where the middle of its face is (it rises as it's thrown), and how much of its face shows.
  const place = useDerivedValue(() => {
    const air = Math.sin(Math.PI * toss.value);
    return [{ translateX: cx }, { translateY: cy - air * r * 1.5 }, { scale: 1 + air * 0.18 }];
  });
  const squash = useDerivedValue(() => [{ scaleY: Math.max(0.03, Math.abs(Math.cos(turn.value)) * TILT) }]);
  const heads = useDerivedValue(() => (Math.cos(turn.value) >= 0 ? 1 : 0));
  const tails = useDerivedValue(() => 1 - heads.value);
  const shadow = useDerivedValue(() => {
    const air = Math.sin(Math.PI * toss.value);
    return [{ translateX: cx + r * 0.08 }, { translateY: cy + r * 0.3 }, { scale: 1 - air * 0.35 }, { scaleY: TILT }];
  });
  const faint = useDerivedValue(() => 0.5 - Math.sin(Math.PI * toss.value) * 0.3);
  return (
    <Canvas style={{ width, height }} pointerEvents="none">
      <Group transform={shadow} opacity={faint}>
        <Circle cx={0} cy={0} r={r} color="#000">
          <BlurMask blur={r * 0.12} style="normal" />
        </Circle>
      </Group>
      <Group transform={place}>
        {Array.from({ length: SLICES }, (_, i) => (
          <Slice key={i} i={SLICES - i} r={r} turn={turn} squash={squash} />
        ))}
        <Group transform={squash}>
          <Group opacity={heads}>
            <Face r={r} art={headsArt} />
          </Group>
          <Group opacity={tails}>
            <Face r={r} art={tailsArt} />
          </Group>
        </Group>
      </Group>
    </Canvas>
  );
}

/** One slice of the coin's edge, the `i`th below its face. */
function Slice({ i, r, turn, squash }: { i: number; r: number; turn: SharedValue<number>; squash: SharedValue<{ scaleY: number }[]> }) {
  // More of the edge shows the more it's turned on its side.
  const down = useDerivedValue(() => [{ translateY: ((r * THICK * (0.55 + 0.45 * Math.abs(Math.sin(turn.value)))) / SLICES) * i }]);
  return (
    <Group transform={down}>
      <Group transform={squash}>
        <Circle cx={0} cy={0} r={r} color={i === SLICES ? '#3f2e07' : i % 2 ? '#c9a133' : '#8f6716'} />
      </Group>
    </Group>
  );
}

/** A side of the coin, about (0, 0): its art, cut just inside its rim so no pale fringe shows round it. */
function Face({ r, art }: { r: number; art: SkiaImage | null }) {
  const round = useMemo(() => Skia.PathBuilder.Make().addCircle(0, 0, r).build(), [r]);
  const out = r * 1.02;
  return (
    <>
      {/* Gold under it, for the moment before the art has loaded. */}
      <Circle cx={0} cy={0} r={r * 0.99} color="#d9a92f" />
      {art ? (
        <Group clip={round}>
          <SkImage image={art} x={-out} y={-out} width={out * 2} height={out * 2} fit="cover" sampling={SMOOTH} />
        </Group>
      ) : null}
    </>
  );
}
