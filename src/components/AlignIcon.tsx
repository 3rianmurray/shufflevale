import { Canvas, Rect } from '@shopify/react-native-skia';

import type { Alignment } from '../lib/sandbox';

/** [x, y, width, height] on a 24-point square. */
type Box = [number, number, number, number];

const EDGE = 1.8;

/** The line things line up on, and the two boxes lined up, for each way (the usual align icons). */
const DRAWINGS: Record<Alignment, { lines: Box[]; boxes: Box[] }> = {
  left: { lines: [[2, 2, EDGE, 20]], boxes: [[5.8, 5, 14, 6], [5.8, 13, 9, 6]] },
  center: { lines: [[12 - EDGE / 2, 2, EDGE, 20]], boxes: [[5, 5, 14, 6], [7.5, 13, 9, 6]] },
  right: { lines: [[22 - EDGE, 2, EDGE, 20]], boxes: [[4.2, 5, 14, 6], [9.2, 13, 9, 6]] },
  top: { lines: [[2, 2, 20, EDGE]], boxes: [[5, 5.8, 6, 14], [13, 5.8, 6, 9]] },
  middle: { lines: [[2, 12 - EDGE / 2, 20, EDGE]], boxes: [[5, 5, 6, 14], [13, 7.5, 6, 9]] },
  bottom: { lines: [[2, 22 - EDGE, 20, EDGE]], boxes: [[5, 4.2, 6, 14], [13, 9.2, 6, 9]] },
  // Space evenly: the outer things stay, the ones between them are spaced equally.
  spreadAcross: { lines: [[2, 2, EDGE, 20], [22 - EDGE, 2, EDGE, 20]], boxes: [[6.6, 6, 4, 12], [13.4, 6, 4, 12]] },
  spreadDown: { lines: [[2, 2, 20, EDGE], [2, 22 - EDGE, 20, EDGE]], boxes: [[6, 6.6, 12, 4], [6, 13.4, 12, 4]] },
};

/**
 * What an Align option does, drawn the way it usually is: the line things line up on, and two boxes lined up on
 * it. Drawn by the app, sized and tinted as a symbol is.
 */
export function AlignIcon({ how, size, color }: { how: Alignment; size: number; color: string }) {
  const u = size / 24;
  const { lines, boxes } = DRAWINGS[how];
  return (
    <Canvas style={{ width: size, height: size, pointerEvents: 'none' }}>
      {lines.map(([x, y, w, h], i) => (
        <Rect key={`l${i}`} x={x * u} y={y * u} width={w * u} height={h * u} color={color} />
      ))}
      {boxes.map(([x, y, w, h], i) => (
        <Rect key={`b${i}`} x={x * u} y={y * u} width={w * u} height={h * u} color={color} />
      ))}
    </Canvas>
  );
}
