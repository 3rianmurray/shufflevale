import { router, useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import type { SymbolViewProps } from 'expo-symbols';
import { useCallback, useEffect, useState } from 'react';
import { Alert, Platform, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { useSharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { ActionSheet } from '../../components/ActionSheet';
import type { SheetAction } from '../../components/ActionSheet';
import { ToolPage } from '../../components/kit/ToolPage';
import { KitTabs } from '../../components/KitTabs';
import { DeckTable } from '../../components/PlayTable';
import { TableTopBar } from '../../components/TableTopBar';
import type { TableControls } from '../../components/TableTopBar';
import type { KitTool, KitToolKind } from '../../lib/types';
import { TabletopSurface } from '../../components/Tabletop';
import { Text } from '../../components/Text';
import * as haptics from '../../lib/haptics';
import { useKitFileActions } from '../../lib/kitActions';
import { useDecks } from '../../lib/DecksContext';
import { buildRows } from '../../lib/groups';
import { newId } from '../../lib/id';
import { movePage, newTool, pageOrder, TOOL_NAMES } from '../../lib/kit';
import { askName } from '../../lib/names';
import { offerTipAfterUses, tipLearned } from '../../lib/tips';
import { playThemeKey, usePlayTheme } from '../../lib/playThemes';
import { themeOf } from '../../lib/tableThemes';
import { colors } from '../../theme';

/** Which menu is open: what to add to the blank page, which deck, a page's own options, or the kit's. */
type Menu = { kind: 'add' } | { kind: 'decks' } | { kind: 'page'; id: string } | { kind: 'kit' };

/**
 * A kit: its decks and dice, one to a page, and after them a blank page where another is added. Tap a page's tab, or
 * swipe sideways, to move to another; hold a tab to move its page or take it out. A swipe that starts on a card is
 * the card's (dragging it to the discard pile, say), never the pager's; and swiping never leaves for the home screen.
 */
export default function SessionScreen() {
  const { id, fresh } = useLocalSearchParams<{ id: string; fresh?: string }>();
  const { decks: allDecks, groups, getSession, getDeck, updateSession, deleteSession } = useDecks();
  const { width } = useWindowDimensions();
  // The pages' pager: kept in a box (not a ref) so the swipe, made once, can move it too.
  const [pager] = useState(() => {
    const box: { view: ScrollView | null } = { view: null };
    return {
      attach: (view: ScrollView | null) => {
        Object.assign(box, { view });
      },
      scrollTo: (x: number, animated = true) => box.view?.scrollTo({ x, animated }),
    };
  });
  const [index, setIndex] = useState(0);
  /** The page on screen's name, menu and undo, for the top bar. */
  const [controls, setControls] = useState<TableControls | null>(null);
  const [menu, setMenu] = useState<Menu | null>(null);
  /** The groups tapped open in the list of decks to add (all start closed). */
  const [openGroups, setOpenGroups] = useState<string[]>([]);

  /** A finger is on a card (the deck on screen says so as it lands): a swipe then is the card's, not the pager's. */
  const touchingCard = useSharedValue(false);
  const onTouchingCard = useCallback((on: boolean) => touchingCard.set(on), [touchingCard]);
  // Where the swipe is (the page on screen, how many, how wide a page is), for the swipe (made once).
  const [swipeTo] = useState(() => {
    const box = { at: 0, count: 0, width: 0 };
    return { set: (next: Partial<typeof box>) => Object.assign(box, next), get: () => box };
  });
  /** Where the finger landed, for the swipe (on the UI thread). */
  const swipeStart = useSharedValue({ x: 0, y: 0 });
  /**
   * Swiping sideways between pages. Watched, not claimed, till the finger has gone clearly sideways; never if it
   * started on a card (whose drag it is) or if it's mostly up and down. Let go, it moves to the page that side (a
   * fair way, or a flick). Nothing past the first or last page.
   */
  const [swipe] = useState(() => {
    const decide = (dx: number, vx: number) => {
      const { at, count, width: w } = swipeTo.get();
      if (Math.abs(dx) < SWIPE_DISTANCE && Math.abs(vx) < SWIPE_SPEED) return;
      const next = dx < 0 ? at + 1 : at - 1;
      if (next < 0 || next >= count) return;
      haptics.tick();
      tipLearned('session-swipe');
      setIndex(next);
      pager.scrollTo(next * w);
    };
    return Gesture.Pan()
      .manualActivation(true)
      .onTouchesDown((e, manager) => {
        const t = e.changedTouches[0];
        if (e.allTouches.length > 1 || !t) return manager.fail();
        swipeStart.set({ x: t.absoluteX, y: t.absoluteY });
      })
      .onTouchesMove((e, manager) => {
        const t = e.allTouches[0];
        // By now the deck has said whether the finger landed on a card.
        if (!t || touchingCard.value || e.allTouches.length > 1) return manager.fail();
        const dx = t.absoluteX - swipeStart.value.x;
        const dy = t.absoluteY - swipeStart.value.y;
        if (Math.abs(dy) > SWIPE_SLOP && Math.abs(dy) > Math.abs(dx)) return manager.fail();
        if (Math.abs(dx) > SWIPE_SLOP && Math.abs(dx) > Math.abs(dy) * 1.5) manager.activate();
      })
      .onEnd((e) => {
        scheduleOnRN(decide, e.translationX, e.velocityX);
      });
  });

  const session = getSession(id);
  const fileActions = useKitFileActions(session, allDecks);
  const theme = themeOf(usePlayTheme(playThemeKey('', id)));
  const tools = session?.tools ?? [];
  const pages = (session ? pageOrder(session) : []).flatMap((pageId): { id: string; name: string; tool?: KitTool }[] => {
    const deck = session?.deckIds.includes(pageId) ? getDeck(pageId) : undefined;
    if (deck) return [{ id: pageId, name: deck.name }];
    const tool = tools.find((t) => t.id === pageId);
    // (A kind of tool that's been taken away, the spinner, is left out.)
    return tool && TOOL_NAMES[tool.kind] ? [{ id: pageId, name: TOOL_NAMES[tool.kind], tool }] : [];
  });
  // Several of one tool are numbered, as they come.
  const tabs = pages.map((p) => {
    const same = p.tool ? pages.filter((q) => q.tool?.kind === p.tool!.kind) : [];
    return { id: p.id, name: same.length > 1 ? `${p.name} ${same.findIndex((q) => q.id === p.id) + 1}` : p.name };
  });
  /** The blank page is the one after the last. */
  const current = Math.max(0, Math.min(index, pages.length));

  // A new kit left with nothing in it isn't kept: seen to as the screen goes.
  const [leaving] = useState(() => {
    const box = { fn: () => {} };
    return { set: (fn: () => void) => Object.assign(box, { fn }), run: () => box.fn() };
  });
  useEffect(() => {
    leaving.set(() => {
      if (fresh && session && pages.length === 0) deleteSession(session.id);
    });
  });
  useEffect(() => () => leaving.run(), [leaving]);

  // Turning the screen changes each page's width, and moving or removing pages shifts them: the pager goes back to
  // the page on screen, with no slide.
  const order = pages.map((p) => p.id).join();
  useEffect(() => {
    pager.scrollTo(swipeTo.get().at * width, false);
  }, [width, order, pager, swipeTo]);

  if (!session) {
    return (
      <View style={styles.felt}>
        <TableTopBar controls={null} />
        <View style={[styles.felt, styles.center]}>
          <Text style={styles.muted}>This kit no longer exists.</Text>
        </View>
      </View>
    );
  }

  const goTo = (i: number) => {
    if (i !== current) {
      haptics.tick();
      // After tapping between pages a few times: swiping does it too.
      offerTipAfterUses('session-swipe');
    }
    setIndex(i);
    pager.scrollTo(i * width);
  };
  swipeTo.set({ at: current, count: pages.length + 1, width });

  const move = (from: number, to: number) => {
    updateSession(session.id, { order: movePage(pages.map((p) => p.id), from, to) });
    // Show the page that was moved, where it now is.
    setIndex(to);
    pager.scrollTo(to * width, false);
  };
  const add = (changes: { deckIds?: string[]; tools?: KitTool[] }, pageId: string) => {
    updateSession(session.id, { ...changes, order: [...pages.map((p) => p.id), pageId] });
    // It takes the blank page's place, on screen.
    setIndex(pages.length);
    haptics.success();
  };
  const remove = (pageId: string) => {
    updateSession(session.id, {
      deckIds: session.deckIds.filter((d) => d !== pageId),
      tools: tools.filter((t) => t.id !== pageId),
      order: pages.map((p) => p.id).filter((p) => p !== pageId),
    });
  };
  const addTool = (kind: KitToolKind) => {
    const tool = newTool(kind, newId);
    add({ tools: [...tools, tool] }, tool.id);
  };
  const toolTile = (kind: KitToolKind, ios: SymbolViewProps['name'], other: string) => ({
    label: TOOL_NAMES[kind],
    icon: { ios, android: other, web: other } as SymbolViewProps['name'],
    onPress: () => addTool(kind),
  });

  const rename: SheetAction = {
    label: 'Rename kit',
    opensModal: true,
    onPress: () => askName('Rename kit', session.name, (name) => updateSession(session.id, { name })),
  };
  const drop: SheetAction = {
    label: 'Delete kit',
    destructive: true,
    opensModal: true,
    onPress: () =>
      Alert.alert(`Delete "${session.name}"?`, undefined, [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => {
            router.back();
            deleteSession(session.id);
          },
        },
      ]),
  };
  /** The top bar's controls on the blank page: just the kit's menu. */
  const blank: TableControls = { title: '', canUndo: false, busy: false, undo: () => {}, openMenu: () => setMenu({ kind: 'kit' }) };
  const shownControls = current === pages.length ? blank : controls;

  const spare = allDecks.filter((d) => !session.deckIds.includes(d.id));
  const menuPage = menu?.kind === 'page' ? pages.findIndex((p) => p.id === menu.id) : -1;
  /** The decks not in the kit yet, in the home screen's order and groups (groups with none to add left out). */
  const deckChoices = () => {
    const list: SheetAction[] = [];
    let afterGroup = false;
    for (const row of buildRows(spare, groups.map((g) => ({ ...g, collapsed: !openGroups.includes(g.id) })))) {
      if (row.kind === 'group') {
        const g = groups.find((x) => x.id === row.id);
        const count = spare.filter((d) => d.groupId === row.id).length;
        if (!g || !count) continue;
        const open = openGroups.includes(g.id);
        list.push({ label: g.name, folder: { open, count }, onPress: () => setOpenGroups((all) => (open ? all.filter((x) => x !== g.id) : [...all, g.id])) });
      } else if (row.kind === 'end') {
        // After a group: a little space before the loose decks after it.
        const last = list[list.length - 1];
        afterGroup = !!last && (!!last.folder || !!last.inFolder);
      } else {
        const d = spare.find((x) => x.id === row.id);
        if (!d) continue;
        const inGroup = !!d.groupId && groups.some((g) => g.id === d.groupId);
        list.push({ label: d.name, inFolder: inGroup, groupStart: afterGroup && !inGroup, onPress: () => add({ deckIds: [...session.deckIds, d.id] }, d.id) });
        afterGroup = false;
      }
    }
    return list;
  };
  const actions: SheetAction[] =
    menu?.kind === 'decks'
      ? deckChoices()
      : menu?.kind === 'page' && menuPage >= 0
        ? [
            ...(menuPage > 0 ? [{ label: 'Move left', onPress: () => move(menuPage, menuPage - 1) }] : []),
            ...(menuPage < pages.length - 1 ? [{ label: 'Move right', onPress: () => move(menuPage, menuPage + 1) }] : []),
            {
              label: 'Remove from kit',
              destructive: true,
              // A deck keeps its game; a tool's scores or counts go with it, so ask.
              opensModal: !!pages[menuPage].tool,
              onPress: () => {
                const { id: pageId, tool } = pages[menuPage];
                if (!tool) return remove(pageId);
                Alert.alert(`Remove ${tabs[menuPage].name}?`, undefined, [
                  { text: 'Cancel', style: 'cancel' },
                  { text: 'Remove', style: 'destructive', onPress: () => remove(pageId) },
                ]);
              },
            },
          ]
        : menu?.kind === 'kit'
          ? [rename, ...fileActions, drop]
          : [];

  return (
    <View style={styles.felt}>
      {/* The cloth runs under the top bar and the tabs too, as one surface. */}
      <TabletopSurface theme={theme} />
      {/* The kit's name on top (the tabs below name the pages); tapping it opens the page on screen's menu. */}
      <TableTopBar controls={shownControls && { ...shownControls, title: session.name }} />
      {/* The tabs step away while the deck on screen is being searched (the search is full screen). */}
      <View style={shownControls?.hidden && styles.gone}>
        <KitTabs
          pages={tabs}
          current={current}
          // Not while cards are being dragged.
          disabled={!!shownControls?.busy}
          onPick={goTo}
          onMove={move}
          onHold={(i) => {
            haptics.tick();
            setMenu({ kind: 'page', id: pages[i].id });
          }}
        />
      </View>

      <GestureDetector gesture={swipe}>
        <ScrollView
          ref={(view) => pager.attach(view)}
          horizontal
          pagingEnabled
          // Moved by the tabs, and by swipes that don't start on a card (see swipe).
          scrollEnabled={false}
          showsHorizontalScrollIndicator={false}>
          {pages.map((page, i) => (
            <View key={page.id} style={{ width }}>
              {page.tool ? (
                <ToolPage
                  tool={page.tool}
                  onChange={(next) => updateSession(session.id, { tools: tools.map((t) => (t.id === next.id ? next : t)) })}
                  active={i === current}
                  onControls={setControls}
                  onOpenMenu={() => setMenu({ kind: 'kit' })}
                  onTouching={onTouchingCard}
                />
              ) : (
                <DeckTable deckId={page.id} sessionId={session.id} active={i === current} onControls={setControls} onTouchingCard={onTouchingCard} />
              )}
            </View>
          ))}
          <View style={[{ width }, styles.center]}>
            <Pressable
              onPress={() => setMenu({ kind: 'add' })}
              accessibilityRole="button"
              accessibilityLabel="Add a page"
              style={({ pressed }) => [styles.add, pressed && { opacity: 0.7 }]}>
              <SymbolView name={{ ios: 'plus', android: 'add', web: 'add' }} size={44} weight="medium" tintColor={colors.text} />
            </Pressable>
            <Text style={styles.muted}>Add a page</Text>
          </View>
        </ScrollView>
      </GestureDetector>

      <ActionSheet
        visible={!!menu}
        title={menu?.kind === 'decks' ? 'Choose a deck' : menu?.kind === 'page' ? tabs[menuPage]?.name : menu?.kind === 'kit' ? session.name : 'Add a page'}
        place={Platform.OS === 'ios' && Platform.isPad ? { kind: 'center' } : undefined}
        tiles={
          menu?.kind === 'add'
            ? [
                {
                  label: 'Deck',
                  icon: { ios: 'rectangle.portrait.on.rectangle.portrait', android: 'style', web: 'style' },
                  disabled: spare.length === 0,
                  keepsOpen: true,
                  onPress: () => {
                    setOpenGroups([]);
                    setMenu({ kind: 'decks' });
                  },
                },
                toolTile('dice', 'die.face.5', 'casino'),
                toolTile('coin', 'circle.circle', 'paid'),
                toolTile('counters', 'plusminus', 'exposure'),
                toolTile('score', 'list.number', 'format_list_numbered'),
                toolTile('timer', 'timer', 'timer'),
              ]
            : undefined
        }
        actions={actions}
        onClose={() => setMenu(null)}
      />
    </View>
  );
}

/** A swipe between pages: how far a finger goes before it counts as sideways, and how far (or fast) to change page. */
const SWIPE_SLOP = 24;
const SWIPE_DISTANCE = 70;
const SWIPE_SPEED = 500;

const styles = StyleSheet.create({
  felt: { flex: 1, backgroundColor: colors.felt },
  center: { alignItems: 'center', justifyContent: 'center', gap: 12 },
  muted: { color: colors.textMuted },
  add: {
    width: 104,
    height: 104,
    borderRadius: 52,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(8,18,26,0.55)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.22)',
  },
  gone: { display: 'none' },
});
