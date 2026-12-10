// The chat button beside the pointing one, and the chat it opens (a stopgap: see lib/online/chat). On iPhone it's a
// sheet over the table; on iPad, a little window that stays open while the table's played, dragged by its top.
import { SymbolView } from 'expo-symbols';
import { useEffect, useRef, useState } from 'react';
import { Keyboard, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, TextInput, useWindowDimensions, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { FadeOut, ZoomIn } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import * as haptics from '../lib/haptics';
import { CHAT_LENGTH } from '../lib/online/chat';
import type { ChatMessage } from '../lib/online/chat';
import { readChat, sendChat } from '../lib/online/room';
import { colors } from '../theme';
import { seatColor } from './OnlineMarks';
import { Text } from './Text';

const BUTTON = 44;
const IS_PAD = Platform.OS === 'ios' && Platform.isPad;
const WINDOW_W = 320;
const WINDOW_H = 380;
/** How long a new message stays popped up. */
const BUBBLE_MS = 7000;

/** The iPad's window: whether it's open, and where it's been dragged to. Kept as the table's left and come back to. */
const kept = { open: false, spot: null as { x: number; y: number } | null };
function keep(change: Partial<typeof kept>) {
  Object.assign(kept, change);
}

/** How much of the bottom of the screen the keyboard covers (not a small, floating one: it's moved out of the way). */
function useKeyboardHeight() {
  const [height, setHeight] = useState(0);
  const { width: screenW, height: screenH } = useWindowDimensions();
  useEffect(() => {
    const heard = Keyboard.addListener('keyboardWillChangeFrame', ({ endCoordinates: k }) => setHeight(k.width >= screenW - 1 ? Math.max(0, screenH - k.screenY) : 0));
    return () => heard.remove();
  }, [screenW, screenH]);
  return height;
}

export function ChatButton({
  id,
  shown,
  left,
  top,
  areaW,
  areaH,
  messages,
  heard,
  read,
  seat,
  name,
}: {
  id: string;
  /** Whether the button's there just now (not while the tools are out, say). The iPad's window stays all the same. */
  shown: boolean;
  left: number;
  top: number;
  /** The table's view. */
  areaW: number;
  areaH: number;
  messages: ChatMessage[];
  /** The last message to come from someone else: popped up for a bit, unless the chat's open. */
  heard?: ChatMessage;
  /** The last message seen here. */
  read?: string;
  seat: number;
  name: (seat: number) => string;
}) {
  const [open, setOpen] = useState(() => IS_PAD && kept.open);
  const [text, setText] = useState('');
  const scroll = useRef<ScrollView>(null);
  const insets = useSafeAreaInsets();
  const { height: screenH } = useWindowDimensions();
  const keys = useKeyboardHeight();
  const last = messages[messages.length - 1];
  const unread = !!last && last.seat !== seat && last.key !== read;
  const showing = open && (IS_PAD || shown);
  useEffect(() => {
    if (showing && last) readChat(id, last.key);
  }, [showing, last, id]);
  /** The message that's been popped up and put away (one from before this was on screen isn't popped up again). */
  const [popped, setPopped] = useState(heard?.key);
  const bubble = heard && heard.key !== popped && !showing ? heard : null;
  useEffect(() => {
    if (!heard) return;
    const timer = setTimeout(() => setPopped(heard.key), BUBBLE_MS);
    return () => clearTimeout(timer);
  }, [heard]);
  const show = (on: boolean) => {
    if (IS_PAD) keep({ open: on });
    if (!on) Keyboard.dismiss();
    else setPopped(heard?.key);
    setOpen(on);
  };
  const send = () => {
    if (!text.trim()) return;
    if (!sendChat(id, text)) return;
    haptics.tick();
    setText('');
  };

  // The window's place: where it was dragged to, or else above the buttons but high enough that the keyboard comes up
  // under it, so nothing in it moves as it's typed in. Its height is the same with the keyboard or without (changed,
  // the messages would scroll). Only one dragged down where the keyboard goes is lifted clear while typing.
  const tall = areaH || screenH;
  /** About how much the keyboard will cover, wider than tall or not. */
  const room = areaW > tall ? 500 : 430;
  const high = Math.max(260, Math.min(WINDOW_H, tall - room - insets.top - 16));
  const within = (p: { x: number; y: number }) => ({
    x: Math.max(8, Math.min(p.x, areaW - WINDOW_W - 8)),
    y: Math.max(insets.top + 8, Math.min(p.y, tall - high - 8)),
  });
  const [spot, setSpot] = useState(kept.spot);
  const at = within(spot ?? { x: left + 98 - WINDOW_W, y: Math.min(top - high - 64, tall - room - high) });
  const place = { x: at.x, y: keys ? Math.max(insets.top + 8, Math.min(at.y, tall - keys - high - 8)) : at.y };
  /** Where the window was as a drag of it began. */
  const [drag] = useState(() => {
    let from = { x: 0, y: 0 };
    return { begin: (p: { x: number; y: number }) => (from = p), from: () => from };
  });
  const move = Gesture.Pan()
    .runOnJS(true)
    .onStart(() => {
      drag.begin(place);
    })
    .onUpdate((e) => {
      const from = drag.from();
      const to = within({ x: from.x + e.translationX, y: from.y + e.translationY });
      keep({ spot: to });
      setSpot(to);
    });

  const header = (
    <View style={[styles.header, IS_PAD && styles.handle]}>
      <Text style={styles.title}>Chat</Text>
      <Pressable onPress={() => show(false)} hitSlop={10} accessibilityRole="button" accessibilityLabel="Close chat">
        <SymbolView name={{ ios: 'xmark', android: 'close', web: 'close' }} size={17} tintColor={colors.textMuted} />
      </Pressable>
    </View>
  );
  const talk = (
    <>
      <ScrollView
        ref={scroll}
        style={IS_PAD ? styles.fill : styles.list}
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
    </>
  );

  return (
    <>
      {shown ? (
        <Pressable
          onPress={() => {
            haptics.tick();
            show(!open);
          }}
          style={[styles.button, { left, top }]}
          accessibilityRole="button"
          accessibilityLabel={unread ? 'Chat, new message' : 'Chat'}>
          <SymbolView name={{ ios: 'bubble.left.fill', android: 'chat_bubble', web: 'chat_bubble' }} size={19} tintColor={colors.text} />
          {unread ? <View style={styles.dot} /> : null}
        </Pressable>
      ) : null}
      {bubble ? (
        // Over the buttons, in their corner: the new message, big enough not to be missed. A tap opens the chat.
        <Animated.View
          key={bubble.key}
          entering={ZoomIn.springify().damping(14)}
          exiting={FadeOut}
          style={[styles.bubbleAt, { right: Math.max(8, areaW - (left + 98)), bottom: tall - top + 10 }]}>
          <Pressable
            onPress={() => {
              haptics.tick();
              show(true);
            }}
            style={[styles.bubble, { borderColor: seatColor(bubble.seat) }]}
            accessibilityRole="button"
            accessibilityLabel={`${name(bubble.seat)} says ${bubble.text}`}>
            <Text style={[styles.bubbleWho, { color: seatColor(bubble.seat) }]}>{name(bubble.seat)}</Text>
            <Text style={styles.bubbleSaid} numberOfLines={4}>
              {bubble.text}
            </Text>
          </Pressable>
        </Animated.View>
      ) : null}
      {IS_PAD ? (
        open ? (
          <View style={[styles.window, { left: place.x, top: place.y, height: high }]}>
            <GestureDetector gesture={move}>
              <View collapsable={false}>{header}</View>
            </GestureDetector>
            {talk}
          </View>
        ) : null
      ) : (
        <Modal visible={showing} transparent animationType="fade" onRequestClose={() => show(false)} supportedOrientations={['portrait', 'landscape']}>
          <KeyboardAvoidingView behavior="padding" style={styles.screen}>
            <Pressable style={StyleSheet.absoluteFill} onPress={() => show(false)} accessibilityLabel="Close chat" />
            <View style={[styles.panel, { paddingBottom: Math.max(10, insets.bottom) }]}>
              {header}
              {talk}
            </View>
          </KeyboardAvoidingView>
        </Modal>
      )}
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
  bubbleAt: { position: 'absolute', alignItems: 'flex-end', maxWidth: IS_PAD ? 360 : 280 },
  bubble: {
    backgroundColor: colors.surfaceRaised,
    borderWidth: 3,
    borderRadius: 20,
    borderBottomRightRadius: 6,
    paddingHorizontal: 16,
    paddingVertical: 10,
    shadowColor: '#000',
    shadowOpacity: 0.5,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 5 },
  },
  bubbleWho: { fontSize: IS_PAD ? 16 : 14, fontWeight: '800', marginBottom: 2 },
  bubbleSaid: { color: colors.text, fontSize: IS_PAD ? 22 : 18, fontWeight: '600' },
  screen: { flex: 1, justifyContent: 'flex-end', alignItems: 'center', backgroundColor: 'rgba(0,0,0,0.35)' },
  panel: { width: '100%', maxWidth: 460, maxHeight: '75%', backgroundColor: colors.surfaceRaised, borderTopLeftRadius: 16, borderTopRightRadius: 16, paddingHorizontal: 12, paddingTop: 12 },
  window: {
    position: 'absolute',
    width: WINDOW_W,
    backgroundColor: colors.surfaceRaised,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.22)',
    paddingHorizontal: 12,
    paddingBottom: 10,
    shadowColor: '#000',
    shadowOpacity: 0.4,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
  },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 },
  handle: { paddingTop: 12, paddingBottom: 4, marginBottom: 4 },
  title: { color: colors.text, fontSize: 17, fontWeight: '700' },
  list: { flexShrink: 1 },
  fill: { flex: 1 },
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
