import { useState } from 'react';
import { Pressable, View } from 'react-native';

import * as haptics from '../../lib/haptics';
import { playSound } from '../../lib/sounds';
import { Button } from '../Button';
import { TablePieceView } from '../TablePieceView';
import { Text } from '../Text';
import { parts } from './parts';
import type { ToolProps } from './ToolPage';

/** One big piece in the middle of the page; a tap on it (or the button) throws it. */
function Thrown({
  kind,
  value,
  across,
  label,
  result,
  onThrow,
}: {
  kind: 'coin' | 'spinner';
  value: number;
  /** How wide the piece is at its own size (see lib/sandbox's PIECE_SIZE). */
  across: number;
  label: string;
  result?: string;
  onThrow: () => void;
}) {
  const [area, setArea] = useState({ width: 0, height: 0 });
  const [rollKey, setRollKey] = useState(0);
  const size = Math.min(area.width, area.height) * 0.6;
  const press = () => {
    haptics.deal();
    setRollKey((k) => k + 1);
    onThrow();
  };
  return (
    <>
      <Text style={parts.big} accessibilityLiveRegion="polite">
        {result ?? ' '}
      </Text>
      <View style={parts.area} onLayout={(e) => setArea({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })}>
        {size > 0 ? (
          <>
            <TablePieceView piece={{ id: kind, kind, value, x: area.width / 2, y: area.height / 2, scale: size / across }} rollKey={rollKey} />
            <Pressable
              onPress={press}
              accessibilityRole="button"
              accessibilityLabel={label}
              style={{ position: 'absolute', left: (area.width - size) / 2, top: (area.height - size) / 2, width: size, height: size }}
            />
          </>
        ) : null}
      </View>
      <View style={parts.controls}>
        <Button label={label} variant="primary" onPress={press} />
      </View>
    </>
  );
}

export function CoinPage({ tool, change }: ToolProps<'coin'>) {
  return (
    <Thrown
      kind="coin"
      across={58}
      value={tool.value}
      label="Flip"
      result={tool.value === 1 ? 'Heads' : 'Tails'}
      onThrow={() => {
        playSound('coinFlip');
        change({ ...tool, value: Math.random() < 0.5 ? 1 : 2 });
      }}
    />
  );
}

export function SpinnerPage({ tool, change }: ToolProps<'spinner'>) {
  return <Thrown kind="spinner" across={120} value={tool.value} label="Spin" onThrow={() => change({ ...tool, value: Math.floor(Math.random() * 360) })} />;
}
