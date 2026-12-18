import { useState } from 'react';
import { Alert, Modal, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Image } from 'expo-image';

import * as haptics from '../lib/haptics';
import type { SandboxCard, TablePiece } from '../lib/sandbox';
import { imageUri } from '../lib/storage';
import type { Deck } from '../lib/types';
import { colors } from '../theme';
import { Button } from './Button';
import { CardView } from './CardView';
import { Text } from './Text';
import { ALL_ORIENTATIONS } from '../lib/orientations';

const COLUMNS = 4;
const GAP = 10;
const PAD = 16;

/** The picture that stands for a custom thing in the trash: its own, or its first face's. */
const thumbnailOf = (p: TablePiece): string | undefined => p.image ?? p.faces?.find((f): f is string => !!f) ?? undefined;

/** What a custom thing is called, for its accessibility label. */
const nameOfPiece = (p: TablePiece): string => (p.kind === 'art' ? 'Custom art' : p.kind === 'die' ? 'Custom die' : p.kind === 'coin' ? 'Custom coin' : 'Custom token');

/**
 * A table's trash: what was taken off it, newest first and face up: cards, and custom things (art, tokens, dice with
 * their own faces), each shown as a picture. Tick some to put them back on the table (the cards as one face-up
 * stack), or empty it for good.
 */
export function TrashModal({
  visible,
  cards,
  pieces = [],
  decks,
  onPutBack,
  onDelete,
  onEmpty,
  onClose,
}: {
  visible: boolean;
  /** The trash, oldest first (as the table keeps it). */
  cards: SandboxCard[];
  /** Custom things in it, oldest first. */
  pieces?: TablePiece[];
  decks: Map<string, Deck>;
  onPutBack: (iids: string[], pieceIds: string[]) => void;
  /** The ticked ones removed for good (cards by instance id, custom things by id). */
  onDelete: (iids: string[], pieceIds: string[]) => void;
  onEmpty: () => void;
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  // What's ticked: a card's instance id, or a custom thing's id behind `piece:`.
  const [chosen, setChosen] = useState<string[]>([]);
  const entries = [
    ...[...pieces].reverse().map((p) => ({ key: `piece:${p.id}`, piece: p, card: undefined as SandboxCard | undefined })),
    ...[...cards].reverse().map((c) => ({ key: c.iid, piece: undefined as TablePiece | undefined, card: c })),
  ];
  const cardW = (width - PAD * 2 - GAP * (COLUMNS - 1)) / COLUMNS;
  const ticked = chosen.filter((key) => entries.some((e) => e.key === key));
  const all = entries.length > 0 && ticked.length === entries.length;
  const shown = entries;

  const close = () => {
    setChosen([]);
    onClose();
  };

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" supportedOrientations={ALL_ORIENTATIONS} onRequestClose={close}>
      <View style={[styles.screen, { paddingBottom: insets.bottom + 12 }]}>
        <View style={styles.header}>
          {shown.length > 1 ? (
            <Pressable
              onPress={() => {
                setChosen(all ? [] : shown.map((e) => e.key));
                haptics.tick();
              }}
              hitSlop={10}
              accessibilityRole="button">
              <Text style={styles.link}>{all ? 'Deselect All' : 'Select All'}</Text>
            </Pressable>
          ) : (
            <View style={{ width: 80 }} />
          )}
          <Text style={styles.title}>Trash</Text>
          <Pressable onPress={close} hitSlop={10} accessibilityRole="button">
            <Text style={[styles.link, { fontWeight: '800' }]}>Done</Text>
          </Pressable>
        </View>

        {shown.length ? (
          <ScrollView contentContainerStyle={styles.grid}>
            {shown.map(({ key, piece, card: c }) => {
              const deck = c ? decks.get(c.deckId) : undefined;
              const card = c ? deck?.cards.find((k) => k.id === c.cardId) : undefined;
              if (c && !deck) return null;
              const on = ticked.includes(key);
              const thumb = piece ? thumbnailOf(piece) : undefined;
              return (
                <Pressable
                  key={key}
                  onPress={() => {
                    setChosen((x) => (x.includes(key) ? x.filter((i) => i !== key) : [...x, key]));
                    haptics.tick();
                  }}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: on }}
                  accessibilityLabel={piece ? nameOfPiece(piece) : (card?.name ?? 'Card')}
                  style={{ width: cardW }}>
                  <View style={!on && ticked.length ? styles.dim : undefined}>
                    {piece ? (
                      <View style={[styles.thing, { width: cardW, height: cardW * 1.4 }]}>
                        {thumb ? <Image source={imageUri(thumb)} style={styles.thumb} contentFit="contain" cachePolicy="memory-disk" /> : null}
                      </View>
                    ) : deck ? (
                      <CardView deck={deck} card={card} width={cardW} />
                    ) : null}
                  </View>
                  <View style={[styles.tick, on && styles.ticked]}>{on ? <Text style={styles.tickMark}>✓</Text> : null}</View>
                </Pressable>
              );
            })}
          </ScrollView>
        ) : (
          <Text style={styles.empty}>Nothing in the trash. Cards and custom pieces taken off the table go here.</Text>
        )}

        <View style={styles.footer}>
          <Button
            label={ticked.length ? `Put ${ticked.length} back on the table` : 'Tap to put them back'}
            variant="primary"
            disabled={!ticked.length}
            onPress={() => {
              onPutBack(
                ticked.filter((k) => !k.startsWith('piece:')),
                ticked.filter((k) => k.startsWith('piece:')).map((k) => k.slice('piece:'.length)),
              );
              close();
            }}
          />
          {shown.length ? (
            ticked.length ? (
              // Some ticked: delete just those for good. (Nothing ticked: the whole trash.)
              <Button
                label={`Delete ${ticked.length} for good`}
                variant="danger"
                onPress={() => {
                  haptics.warn();
                  Alert.alert(`Delete ${ticked.length} for good?`, undefined, [
                    { text: 'Cancel', style: 'cancel' },
                    {
                      text: 'Delete',
                      style: 'destructive',
                      onPress: () => {
                        onDelete(
                          ticked.filter((k) => !k.startsWith('piece:')),
                          ticked.filter((k) => k.startsWith('piece:')).map((k) => k.slice('piece:'.length)),
                        );
                        setChosen([]);
                      },
                    },
                  ]);
                }}
              />
            ) : (
              <Button
                label="Empty the trash"
                variant="danger"
                onPress={() => {
                  haptics.warn();
                  Alert.alert('Empty the trash?', 'These leave this table. Gather by Deck still brings whole decks back.', [
                    { text: 'Cancel', style: 'cancel' },
                    { text: 'Empty', style: 'destructive', onPress: onEmpty },
                  ]);
                }}
              />
            )
          ) : null}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: PAD },
  title: { color: colors.text, fontSize: 17, fontWeight: '700' },
  link: { color: colors.accent, fontSize: 16, fontWeight: '600' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: GAP, paddingHorizontal: PAD, paddingBottom: 24 },
  empty: { flex: 1, color: colors.textMuted, textAlign: 'center', marginTop: 40, paddingHorizontal: 32 },
  dim: { opacity: 0.45 },
  // A custom thing's picture, in a card-shaped tile like the cards'.
  thing: { borderRadius: 8, backgroundColor: colors.surfaceRaised, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  thumb: { width: '88%', height: '88%' },
  tick: {
    position: 'absolute',
    top: 5,
    left: 5,
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    borderColor: '#fff',
    backgroundColor: 'rgba(0,0,0,0.35)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  ticked: { backgroundColor: colors.accent, borderColor: colors.accent },
  tickMark: { color: colors.accentText, fontSize: 13, fontWeight: '800' },
  footer: { gap: 10, paddingHorizontal: PAD, paddingTop: 8, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
});
