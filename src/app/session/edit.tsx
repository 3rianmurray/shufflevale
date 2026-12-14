import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '../../components/Button';
import { DeckPicker, pickerStyles as styles } from '../../components/DeckPicker';
import { useDecks } from '../../lib/DecksContext';
import { newId } from '../../lib/id';
import { newDicePage } from '../../lib/kit';
import { MAX_NAME_LENGTH } from '../../lib/names';
import type { DicePage } from '../../lib/types';
import { colors } from '../../theme';
import { MAX_TEXT_SCALE, Text } from '../../components/Text';

/**
 * Create a kit (no `id`) or edit one: a name, the decks to swipe between, in the order they were picked, and any
 * dice pages, which come after them.
 */
export default function EditSessionScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { getSession, createSession, updateSession, deleteSession, sessions } = useDecks();
  const insets = useSafeAreaInsets();
  const existing = id ? getSession(id) : undefined;
  const [name, setName] = useState(existing?.name ?? `Kit ${sessions.length + 1}`);
  const [picked, setPicked] = useState<string[]>(existing?.deckIds ?? []);
  const [dicePages, setDicePages] = useState<DicePage[]>(existing?.dicePages ?? []);
  const pages = picked.length + dicePages.length;

  const save = () => {
    const trimmed = name.trim() || 'Kit';
    if (existing) {
      // (Pages kept here keep their dice as they are now.)
      const now = existing.dicePages ?? [];
      updateSession(existing.id, { name: trimmed, deckIds: picked, dicePages: dicePages.map((p) => now.find((q) => q.id === p.id) ?? p) });
      router.back();
    } else {
      const session = createSession(trimmed, picked, dicePages);
      router.replace({ pathname: '/session/[id]', params: { id: session.id } });
    }
  };

  const confirmDelete = () => {
    if (!existing) return;
    Alert.alert(`Delete "${existing.name}"?`, 'The decks themselves are kept.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          deleteSession(existing.id);
          router.dismissTo('/');
        },
      },
    ]);
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <Stack.Screen options={{ title: existing ? 'Edit Kit' : 'New Kit' }} />
      <DeckPicker
        picked={picked}
        onChange={setPicked}
        header={
          <View style={{ gap: 8, marginBottom: 6 }}>
            <Text style={styles.label}>Kit name</Text>
            <TextInput
              maxFontSizeMultiplier={MAX_TEXT_SCALE}
              value={name}
              onChangeText={setName}
              maxLength={MAX_NAME_LENGTH}
              style={styles.input}
              placeholder="e.g. Zombicide"
              placeholderTextColor={colors.textMuted}
              returnKeyType="done"
            />
            <Text style={[styles.label, { marginTop: 12 }]}>Dice</Text>
            {dicePages.map((p, i) => (
              <Button
                key={p.id}
                label={`Remove ${dicePages.length > 1 ? `Dice ${i + 1}` : 'dice page'}`}
                onPress={() => setDicePages((all) => all.filter((q) => q.id !== p.id))}
              />
            ))}
            <Button label="Add a dice page" onPress={() => setDicePages((all) => [...all, newDicePage(newId)])} />
            <Text style={[styles.label, { marginTop: 12 }]}>Decks</Text>
            <Text style={styles.help}>
              Tap decks in the order you want to swipe through them, or tick a group to add all its decks.
            </Text>
            {existing ? (
              <Text style={styles.help}>
                Taking a deck out keeps its game. Add it back later to pick up where you left off.
              </Text>
            ) : null}
          </View>
        }
        footer={
          existing ? (
            <View style={{ marginTop: 24 }}>
              <Button label="Delete kit" variant="danger" onPress={confirmDelete} />
            </View>
          ) : null
        }
      />
      <View style={[styles.footer, { paddingBottom: insets.bottom + 12 }]}>
        <Button
          label={pages === 0 ? 'Add a deck or dice' : existing ? 'Save' : `Start kit · ${pages} ${pages === 1 ? 'page' : 'pages'}`}
          variant="primary"
          disabled={pages === 0}
          onPress={save}
        />
      </View>
    </View>
  );
}
