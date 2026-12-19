import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import type { GestureResponderEvent } from 'react-native';

import * as haptics from '../../lib/haptics';
import { newId } from '../../lib/id';
import { addDie, clearSpot, diceGrid, diceTotal, KIT_DIE_SIDES, MAX_KIT_DICE, onPage, removeSelected, rollKit, rollTargets, scatter, settleDice, toggleSelect } from '../../lib/kit';
import { playSound } from '../../lib/sounds';
import { Button } from '../Button';
import { Dice3DContext, ROLL_MS, TablePieceView } from '../TablePieceView';
import { Text } from '../Text';
import { DieMenu } from './DieMenu';
import type { DieMenuState } from './DieMenu';
import { parts } from './parts';
import type { ToolProps } from './ToolPage';
import type { DiceTool } from '../../lib/types';

/** How far a finger goes on a die before it's dragging it rather than tapping it. */
const DRAG_SLOP = 8;
/** How long a finger rests on a die to open its menu. */
const HOLD_MS = 420;
/** Two taps on a die within this long of each other are a double tap. */
const DOUBLE_MS = 300;

/**
 * Dice: Roll throws them across the page (or in place, kept in a grid), and they can be dragged about. Tap dice to
 * pick them out: then Roll throws just those, and Remove takes them away.
 */
export function DicePage({ tool, change, set, onTouching }: ToolProps<'dice'>) {
  const [area, setArea] = useState({ width: 0, height: 0 });
  /** Each die's latest throw: which one, and where it set off from. */
  const [rolls, setRolls] = useState<Record<string, { key: number; dx: number; dy: number }>>({});
  const [drag, setDrag] = useState<{ id: string; dx: number; dy: number } | null>(null);

  // Kept in from the edges, however many there are. Bigger where there's room for them (an iPad).
  const wide = area.width > 600;
  const margin = wide ? 56 : 24;
  const grid = diceGrid(tool.dice.length, area.width - margin * 2, area.height - margin * 2, wide ? 180 : 120);
  const size = grid.size;
  /**
   * Where each die lies: where it was left, or its place in the grid. Loose ones that would now overlap (they're
   * drawn bigger once some are taken away) are moved apart; with no room for that, they're in the grid.
   */
  const at = useMemo(() => {
    const inGrid = tool.dice.map((_, i) => ({ x: (grid.at[i]?.x ?? 0) + margin, y: (grid.at[i]?.y ?? 0) + margin }));
    if (tool.grid || !size) return inGrid;
    const left = tool.dice.map((d, i) =>
      d.x === undefined || d.y === undefined ? inGrid[i] : onPage({ x: d.x * area.width, y: d.y * area.height }, size, area.width, area.height),
    );
    return settleDice(left, [], size, area.width, area.height) ?? inGrid;
    // (The grid follows from the rest: the dice and the page's size.)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tool.dice, tool.grid, area.width, area.height, size, margin]);
  const share = (p: { x: number; y: number }) => ({ x: p.x / area.width, y: p.y / area.height });
  /** The dice of `page`, loose, each left where it lies now (or where `spots` has it). */
  const leftAt = (page: DiceTool, spots: Map<string, { x: number; y: number }>) =>
    page.dice.map((d) => {
      const i = tool.dice.findIndex((x) => x.id === d.id);
      const spot = spots.get(d.id) ?? at[i];
      return spot ? { ...d, ...share(spot) } : d;
    });
  /** Those being thrown: drawn over the rest till they've landed. */
  const [airborne, setAirborne] = useState<string[]>([]);
  const landing = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(landing.current), []);
  /** A die nearer the bottom is drawn over one above it; those thrown over both, and one being dragged over all. */
  const layerOf = (i: number) => {
    const { id } = tool.dice[i];
    const n = tool.dice.length;
    const below = at.filter((p, j) => p.y < at[i].y || (p.y === at[i].y && j < i)).length;
    return drag?.id === id ? n * 2 : below + (airborne.includes(id) ? n : 0);
  };

  /** Rolls what's picked (or all), or just the die named, from the page as given. */
  const roll = (from: DiceTool = tool, only?: string) => {
    const thrown = rollTargets(from, only);
    if (!thrown.length || !size) return;
    playSound(thrown.length === 1 ? 'dieRoll' : 'diceRoll');
    haptics.deal();
    setTimeout(haptics.tick, 280);
    setTimeout(haptics.tick, 500);
    const ids = new Set(thrown.map((d) => d.id));
    const next = rollKit(from, Math.random, only);
    // Loose dice land somewhere new, clear of those not thrown; in a grid they roll where they are.
    const stay = at.filter((_, i) => !ids.has(tool.dice[i].id));
    // None lands on another: thrown again if they can't all fit, and at worst each rolls where it lies.
    let lands: { x: number; y: number }[] | null = null;
    for (let i = 0; i < 8 && !lands && !tool.grid; i++) lands = settleDice(scatter(thrown.length, stay, area.width, area.height, size), stay, size, area.width, area.height);
    const spots = new Map(lands ? thrown.map((d, i) => [d.id, lands[i]] as const) : []);
    setAirborne([...ids]);
    clearTimeout(landing.current);
    landing.current = setTimeout(() => setAirborne([]), ROLL_MS);
    setRolls((all) => ({
      ...all,
      ...Object.fromEntries(
        tool.dice.flatMap((d, i) => {
          if (!ids.has(d.id)) return [];
          const to = spots.get(d.id);
          // How far it travels to where it lands: a loose die sets off from where it was; one in a grid tumbles
          // where it is, going nowhere.
          const from = to ? { dx: to.x - at[i].x, dy: to.y - at[i].y } : { dx: 0, dy: 0 };
          return [[d.id, { key: (all[d.id]?.key ?? 0) + 1, ...from }]];
        }),
      ),
    }));
    change(tool.grid ? next : { ...next, dice: leftAt(next, spots) });
  };

  const add = (sides: number) => {
    haptics.tick();
    const id = newId();
    const next = addDie(tool, id, sides);
    // Loose, it goes where there's room.
    if (tool.grid || !size) return change(next);
    const [spot] = scatter(1, at, area.width, area.height, size);
    change({ ...next, dice: leftAt(next, new Map([[id, clearSpot(spot, at, size, area.width, area.height) ?? spot]])) });
  };

  const toggleGrid = () => {
    haptics.tick();
    if (!tool.grid || !size) return change({ ...tool, grid: !tool.grid });
    // Let out of the grid, they stay where they are till rolled or dragged.
    change({ ...tool, grid: false, dice: tool.dice.map((d, i) => ({ ...d, ...share(at[i]) })) });
  };

  /** The die being held: its color and faces (see DieMenu). */
  const [menu, setMenu] = useState<DieMenuState>(null);
  const holding = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(holding.current), []);

  // A finger on a die, followed with the same touch handling cards are dragged with: a tap picks it, a drag moves
  // it, and holding it still opens its menu.
  const finger = useRef({ x: 0, y: 0, moved: false, held: false });
  /** The last die tapped, and when: a second tap on it soon after rolls it. */
  const tapped = useRef({ id: '', at: 0 });
  const moveBy = (e: GestureResponderEvent) => ({ dx: e.nativeEvent.pageX - finger.current.x, dy: e.nativeEvent.pageY - finger.current.y });
  const letGo = () => {
    clearTimeout(holding.current);
    setDrag(null);
    onTouching(false);
  };
  const touches = (i: number) => {
    const d = tool.dice[i];
    return {
      onStartShouldSetResponder: () => true,
      // Kept once taken (in a grid, where nothing's dragged, a swipe across a die may turn the page).
      onResponderTerminationRequest: () => !!tool.grid,
      onResponderGrant: (e: GestureResponderEvent) => {
        finger.current = { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY, moved: false, held: false };
        if (!tool.grid) onTouching(true);
        clearTimeout(holding.current);
        holding.current = setTimeout(() => {
          finger.current.held = true;
          haptics.lift();
          onTouching(false);
          setMenu({ id: d.id, view: 'color' });
        }, HOLD_MS);
      },
      onResponderMove: (e: GestureResponderEvent) => {
        if (finger.current.held) return;
        const { dx, dy } = moveBy(e);
        if (!finger.current.moved) {
          if (Math.hypot(dx, dy) < DRAG_SLOP) return;
          clearTimeout(holding.current);
          finger.current.moved = true;
          if (!tool.grid) haptics.lift();
        }
        if (!tool.grid) setDrag({ id: d.id, dx, dy });
      },
      onResponderRelease: (e: GestureResponderEvent) => {
        letGo();
        if (finger.current.held) return;
        if (!finger.current.moved) {
          // The first tap picks at once; a second puts the pick back as it was, and rolls that die.
          if (tapped.current.id === d.id && Date.now() - tapped.current.at < DOUBLE_MS) {
            tapped.current = { id: '', at: 0 };
            return roll(toggleSelect(tool, d.id), d.id);
          }
          tapped.current = { id: d.id, at: Date.now() };
          haptics.tick();
          return set(toggleSelect(tool, d.id));
        }
        if (tool.grid) return;
        const { dx, dy } = moveBy(e);
        haptics.drop();
        // Let go over another, it comes to rest beside it (with no room anywhere, back where it was).
        const others = at.filter((_, j) => j !== i);
        const spot = clearSpot({ x: at[i].x + dx, y: at[i].y + dy }, others, size, area.width, area.height) ?? at[i];
        change({ ...tool, dice: leftAt(tool, new Map([[d.id, spot]])) });
      },
      onResponderTerminate: letGo,
    };
  };

  const picked = tool.dice.filter((d) => d.selected).length;
  const full = tool.dice.length >= MAX_KIT_DICE;

  return (
    <>
      <Text style={[parts.big, parts.total]} accessibilityLiveRegion="polite">
        {tool.dice.length ? `Total ${diceTotal(tool)}` : 'No dice'}
      </Text>
      <View style={parts.area} onLayout={(e) => setArea({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })}>
        {/* A tap on the cloth lets the picked dice go. */}
        <Pressable
          style={StyleSheet.absoluteFill}
          accessible={false}
          onPress={() => {
            if (picked) set({ ...tool, dice: tool.dice.map((d) => ({ ...d, selected: false })) });
          }}
        />
        <Dice3DContext.Provider value>
          {tool.dice.map((d, i) => {
            if (!size) return null;
            const thrown = rolls[d.id];
            const held = drag?.id === d.id ? drag : null;
            return (
              <TablePieceView
                key={d.id}
                piece={{ id: d.id, kind: 'die', sides: d.sides, value: d.value, angle: d.angle, color: d.color, faces: d.faces, faceColors: d.faceColors, x: at[i].x, y: at[i].y, scale: size / 60 }}
                at={held ? { x: at[i].x + held.dx, y: at[i].y + held.dy } : undefined}
                lifted={!!held}
                // (Never zoomed in on, and bigger than on a table: enough to be sharp as they bounce.)
                oversample={2}
                layer={layerOf(i)}
                rollKey={thrown?.key}
                rollFrom={thrown && { dx: thrown.dx, dy: thrown.dy }}
                selected={d.selected}
              />
            );
          })}
        </Dice3DContext.Provider>
        {tool.dice.map((d, i) =>
          size ? (
            <View
              key={d.id}
              {...touches(i)}
              accessible
              accessibilityRole="button"
              accessibilityLabel={`d${d.sides} showing ${d.value}${d.selected ? ', picked' : ''}`}
              accessibilityActions={[{ name: 'activate' }, { name: 'longpress', label: 'Color' }]}
              onAccessibilityAction={(e) => {
                if (e.nativeEvent.actionName === 'longpress') setMenu({ id: d.id, view: 'color' });
                else set(toggleSelect(tool, d.id));
              }}
              style={{ position: 'absolute', left: at[i].x - size / 2, top: at[i].y - size / 2, width: size, height: size }}
            />
          ) : null,
        )}
      </View>

      <DieMenu tool={tool} change={change} menu={menu} setMenu={setMenu} />
      <Text style={parts.hint}>{picked ? `${picked} picked` : 'Tap to pick, hold for color'}</Text>
      <View style={parts.controls}>
        {[KIT_DIE_SIDES.slice(0, 3), KIT_DIE_SIDES.slice(3)].map((row, i) => (
          <View key={i} style={parts.row}>
            {row.map((sides) => (
              <Button key={sides} label={`+ d${sides}`} disabled={full} style={parts.grow} onPress={() => add(sides)} />
            ))}
          </View>
        ))}
        <View style={parts.row}>
          <Button
            label={picked ? `Remove ${picked}` : 'Remove'}
            disabled={!picked}
            style={parts.grow}
            onPress={() => {
              haptics.tick();
              change(removeSelected(tool));
            }}
          />
          <Button label={tool.grid ? 'Grid ✓' : 'Grid'} style={parts.grow} onPress={toggleGrid} />
          <Button label={picked ? `Roll ${picked}` : 'Roll'} variant="primary" disabled={!tool.dice.length} style={parts.grow} onPress={() => roll()} />
        </View>
      </View>
    </>
  );
}
