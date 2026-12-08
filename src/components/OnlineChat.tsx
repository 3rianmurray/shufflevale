// The chat button beside the pointing one, and the chat it opens (a stopgap: see lib/online/chat).
import { SymbolView } from 'expo-symbols';
import { useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import * as haptics from '../lib/haptics';
import { CHAT_LENGTH } from '../lib/online/chat';
import type { ChatMessage } from '../lib/online/chat';
import { readChat, sendChat } from '../lib/online/room';
import { colors } from '../theme';
import { seatColor } from './OnlineMarks';
import { Text } from './Text';

const BUTTON = 44;

export function ChatButton({
  id,
  left,
  top,
  messages,
  read,
  seat,
  name,
}: {
  id: string;
  left: number;
  top: number;
  messages: ChatMessage[];
  /** The last message seen here. */
  read?: string;
  seat: number;
  name: (seat: number) => string;
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const scroll = useRef<ScrollView>(null);
  const insets = useSafeAreaInsets();
  const last = messages[messages.length - 1];
  const unread = !!last && last.seat !== seat && last.key !== read;
  useEffect(() => {
    if (open && last) readChat(id, last.key);
  }, [open, last, id]);
  const send = () => {
    if (!text.trim()) return;
    if (!sendChat(id, text)) return;
    haptics.tick();
    setText('');
  };
  return (
    <>
      <Pressable
        onPress={() => {
          haptics.tick();
          setOpen(true);
        }}
        style={[styles.button, { left, top }]}
        accessibilityRole="button"
        accessibilityLabel={unread ? 'Chat, new message' : 'Chat'}>
        <SymbolView name={{ ios: 'bubble.left.fill', android: 'chat_bubble', web: 'chat_bubble' }} size={19} tintColor={colors.text} />
        {unread ? <View style={styles.dot} /> : null}
      </Pressable>
      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)} supportedOrientations={['portrait', 'landscape']}>
        <KeyboardAvoidingView behavior="padding" style={styles.screen}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setOpen(false)} accessibilityLabel="Close chat" />
          <View style={[styles.panel, { paddingBottom: Math.max(10, insets.bottom) }]}>
            <View style={styles.header}>
              <Text style={styles.title}>Chat</Text>
              <Pressable onPress={() => setOpen(false)} hitSlop={10} accessibilityRole="button" accessibilityLabel="Close chat">
                <SymbolView name={{ ios: 'xmark', android: 'close', web: 'close' }} size={17} tintColor={colors.textMuted} />
              </Pressable>
            </View>
            <ScrollView
              ref={scroll}
              style={styles.list}
              contentContainerStyle={styles.messages}
              keyboardShouldPersistTaps="handled"
              onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: false })}
              onLayout={() => scroll.current?.scrollToEnd({ animated: false })}>
              {messages.length ? null : <Text style={styles.none}>No messages yet</Text>}
              {messages.map((m) => (
                <View key={m.key} style={[styles.message, m.seat === seat && styles.mine]}>
                  <Text style={[styles.who, { color: seatColor(m.seat) }]}>{name(m.seat)}</Text>
                  <Text style={styles.said}>{m.text}</Text>
                </View>
              ))}
            </ScrollView>
            <View style={styles.row}>
              <TextInput
                value={text}
                onChangeText={setText}
                style={styles.input}
                placeholder="Message"
                placeholderTextColor={colors.textMuted}
                maxLength={CHAT_LENGTH}
                returnKeyType="send"
                submitBehavior="submit"
                onSubmitEditing={send}
                keyboardAppearance="dark"
                maxFontSizeMultiplier={1.25}
              />
              <Pressable onPress={send} disabled={!text.trim()} style={[styles.send, !text.trim() && { opacity: 0.4 }]} accessibilityRole="button" accessibilityLabel="Send">
                <SymbolView name={{ ios: 'arrow.up', android: 'send', web: 'send' }} size={18} weight="bold" tintColor={colors.accentText} />
              </Pressable>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  button: {
    position: 'absolute',
    width: BUTTON,
    height: BUTTON,
    borderRadius: BUTTON / 2,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(8,18,26,0.75)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.22)',
  },
  dot: { position: 'absolute', right: 5, top: 5, width: 11, height: 11, borderRadius: 6, backgroundColor: '#ff5a52' },
  screen: { flex: 1, justifyContent: 'flex-end', alignItems: 'center', backgroundColor: 'rgba(0,0,0,0.35)' },
  panel: { width: '100%', maxWidth: 460, maxHeight: '75%', backgroundColor: colors.surfaceRaised, borderTopLeftRadius: 16, borderTopRightRadius: 16, paddingHorizontal: 12, paddingTop: 12 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 },
  title: { color: colors.text, fontSize: 17, fontWeight: '700' },
  list: { flexShrink: 1 },
  messages: { gap: 8, paddingVertical: 4 },
  none: { color: colors.textMuted, textAlign: 'center', paddingVertical: 16 },
  message: { alignSelf: 'flex-start', maxWidth: '85%', backgroundColor: 'rgba(255,255,255,0.08)', borderRadius: 12, paddingHorizontal: 10, paddingVertical: 6 },
  mine: { alignSelf: 'flex-end' },
  who: { fontSize: 11, fontWeight: '700' },
  said: { color: colors.text, fontSize: 15 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 8 },
  input: { flex: 1, color: colors.text, fontSize: 16, backgroundColor: 'rgba(0,0,0,0.3)', borderRadius: 18, paddingHorizontal: 14, paddingVertical: 9 },
  send: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.accent },
});
