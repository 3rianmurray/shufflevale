import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import * as haptics from '../../lib/haptics';
import type { KitTool } from '../../lib/types';
import type { TableControls } from '../TableTopBar';
import { CoinPage } from './CoinPage';
import { CounterPage } from './CounterPage';
import { DicePage } from './DicePage';
import { ScorePage } from './ScorePage';
import { TimerPage } from './TimerPage';

/** How many changes can be undone. */
const UNDO_STEPS = 30;

/** What each tool's page is given: its tool, and how to change it (`change` can be undone, `set` can't). */
export interface ToolProps<K extends KitTool['kind']> {
  tool: Extract<KitTool, { kind: K }>;
  change: (next: Extract<KitTool, { kind: K }>) => void;
  set: (next: Extract<KitTool, { kind: K }>) => void;
  /** Told while a finger's on something that can be dragged, so a swipe then doesn't turn the page. */
  onTouching: (touching: boolean) => void;
}

/** A kit's page with a tool on it: draws the tool, and gives the top bar its undo and menu while it's on screen. */
export function ToolPage({
  tool,
  onChange,
  active,
  onControls,
  onOpenMenu,
  onTouching,
}: {
  tool: KitTool;
  onChange: (tool: KitTool) => void;
  onTouching: (touching: boolean) => void;
  /** Whether it's the page on screen: only that one reports to the top bar. */
  active: boolean;
  onControls: (controls: TableControls) => void;
  onOpenMenu: () => void;
}) {
  const insets = useSafeAreaInsets();
  const [history, setHistory] = useState<KitTool[]>([]);

  const change = (next: KitTool) => {
    if (next === tool) return;
    setHistory((all) => [...all.slice(1 - UNDO_STEPS), tool]);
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

  const shared = { change, set: onChange, onTouching };
  let body: ReactNode;
  if (tool.kind === 'dice') body = <DicePage tool={tool} {...shared} />;
  else if (tool.kind === 'coin') body = <CoinPage tool={tool} {...shared} />;
  else if (tool.kind === 'counters') body = <CounterPage tool={tool} {...shared} />;
  else if (tool.kind === 'score') body = <ScorePage tool={tool} {...shared} />;
  else body = <TimerPage tool={tool} {...shared} />;

  return <View style={[styles.page, { paddingBottom: insets.bottom + 12, paddingLeft: 16 + insets.left, paddingRight: 16 + insets.right }]}>{body}</View>;
}

const styles = StyleSheet.create({ page: { flex: 1, gap: 8 } });
