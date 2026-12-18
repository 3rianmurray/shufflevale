// The gold outline round what's picked out on a table. It's drawn on the table, which the camera scales, so its
// width is worked back from the zoom: the same on screen however far in or out the table is. The width follows the
// camera on the animation thread, so zooming redraws nothing.
import { createContext, useContext } from 'react';
import Animated, { useAnimatedStyle, useDerivedValue } from 'react-native-reanimated';
import type { SharedValue } from 'react-native-reanimated';

import { colors } from '../theme';

/** The outline's width on screen, in points. */
const RING = 2.5;
/** Its most in the table's own units (zoomed far out), so it stays within a piece's drawing. */
const RING_MAX = 16;
/** Its width off a table (a menu's preview, a kit's dice page), where nothing is zoomed. */
const RING_FLAT = 3;

/** How many of the table's units make one screen point (one over the zoom); null off a table. */
export const ScreenPointContext = createContext<SharedValue<number> | null>(null);

/**
 * The outline's width for a drawing made `os` times the size it lies, for a Skia stroke. (Read outside the canvas and
 * passed in: context doesn't reach inside one.)
 */
export function useRingWidth(os: number): SharedValue<number> {
  const point = useContext(ScreenPointContext);
  return useDerivedValue(() => (point ? Math.min(RING_MAX, RING * point.value) : RING_FLAT) * os);
}

/**
 * The outline as a view laid round its parent (rounded as `radius`, the parent's own corners, and `gap` out from it),
 * growing outward as it widens, so it never covers what it's round.
 */
export function SelectionRing({ radius, gap = 0, dashed = false }: { radius: number; gap?: number; dashed?: boolean }) {
  const point = useContext(ScreenPointContext);
  const style = useAnimatedStyle(() => {
    const width = point ? Math.min(RING_MAX, RING * point.value) : RING_FLAT;
    const out = -(gap + width);
    return { left: out, top: out, right: out, bottom: out, borderWidth: width, borderRadius: radius + gap + width };
  });
  return (
    <Animated.View
      pointerEvents="none"
      style={[{ position: 'absolute', borderColor: colors.accent, borderStyle: dashed ? 'dashed' : 'solid' }, style]}
    />
  );
}
