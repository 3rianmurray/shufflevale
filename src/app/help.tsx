import { router } from 'expo-router';
import { Platform, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '../components/Button';
import { Text } from '../components/Text';
import { useExamples } from '../lib/examples';
import { ONLINE } from '../lib/online/config';
import { startTour } from '../lib/tour';
import { colors } from '../theme';

/**
 * Gestures and tips, a section per part of the app: only what can't be seen on screen (swipes, holds, double taps,
 * second fingers, and things that happen by themselves). What a button or menu does, it shows when it's tapped.
 */
const TIPS: { title: string; tips: [string, string][] }[] = [
  {
    title: 'Home',
    tips: [
      ['Swipe a row', 'Right to duplicate it, left to delete it.'],
      ['Hold and drag a row', 'Reorder it within its section. Drop a deck, table or kit under a group to file it there.'],
    ],
  },
  {
    title: 'Making decks',
    tips: [
      ['Hold and drag a card', 'Reorder the deck. Tap other cards with a second finger to carry them too.'],
      ['Hold a ticked card', 'While selecting, moves every ticked card together.'],
      ['Sprite sheets', 'The grid is found for you; slide a finger across a number to change it. Tap or drag across cards to leave them out.'],
      ['Scanning cards', 'Lay each card on a plain background. Choose Rectangle to have each card found and straightened, or Cut out for cards of other shapes. The lightning bolt turns the flash on for each shot, and 2× zooms the camera in; both are off unless you turn them on.'],
      ['Fixing a scan', 'Tap the small picture in the corner to see every shot: retake or delete one, or tap Corner pin to drag its four corners onto the card’s. If a card can’t be found, its corners open by themselves.'],
      ['Corner pinning a picture', 'A picture from Photos or Files is used whole. To straighten a photo of a card, tap it, then Corner pin: its corners start on the card, found for you. Drag any that are off. Pinch to zoom in, and drag with one finger away from the corners to move around.'],
      ['Straightening custom art', 'A photo taken for a board or other custom art opens over a grid: rotate, tilt and stretch it with the sliders till it runs true. Art already on a table has Straighten in its options.'],
      ['Cutting out custom art', 'As art comes in, you’re asked whether to cut it out of its background. Cut out is in its options too.'],
      ['Cards with their own backs','Turn on Backs too when scanning: it asks for each card’s front, then its back. Or add a sheet of backs when you check the cards: each pairs with the card of the same number.'],
      ['Cards with odd shapes', 'Scan them with Cut out chosen. Photos added together can be cut out when you check them: tap Cut out every card.'],
    ],
  },
  {
    title: 'Playing a deck or kit',
    tips: [
      ['Drag the top card', 'Onto the discard pile to turn it over, or onto the trash can to take it out of the game.'],
      ['Swipe sideways', 'In a kit, move between its pages.'],
      ['The + tab', 'Add a deck, dice, a timer and more to a kit.'],
      ['Hold a tab', 'Its options open, to move or remove its page. Or keep holding and drag it to move the page there.'],
      ['Tap dice', 'On a kit’s dice page, pick them, then roll or remove just those. Double-tap one to roll it. Tap the empty space to let them go.'],
      ['Drag a die', 'On a kit’s dice page, puts it anywhere (unless Grid is on).'],
      ['Hold a die', 'On a kit’s dice page, change its color, or give a d6 your own faces (Pro).'],
      ['Names, points and times', 'On a kit’s page, tap a counter’s or player’s name to rename it, a score to change it, or a timer’s time to type one in.'],
      ['Hold a card', 'See it full size: the top of the discard pile, or the deck’s back. Spreading two fingers on a face-up card does it too.'],
      ['A card full size', 'Swipe sideways to step to the cards beside it. Pinch in, or swipe it away, to close it.'],
    ],
  },
  {
    title: 'Tables: getting around',
    tips: [
      ['Move around', 'Slide with one finger. Pinch and twist with two to zoom and turn (Lock rotation, in the tools, keeps it from turning).'],
      ['Two-finger double tap', 'Tap twice with two fingers: everything on the table fitted in view.'],
      ['Double-tap the table', 'Zooms in there. Double-tap a zone, or anything locked, to zoom onto it. Double-tap again to fit everything in view.'],
      ['Hold the empty table', 'Add something right there: cards, dice or any component.'],
      ['Hold the tools tab', 'Then drag it up or down its edge, or across to the other side.'],
    ],
  },
  {
    title: 'Tables: cards',
    tips: [
      ['Drag a stack', 'Takes its top card. To move the whole stack, hold it until you feel a tap, then drag.'],
      ['Tap a card', 'Picks it out. Tap it again for its options.'],
      ['Double-tap a card', 'Flips it (a locked one, the camera zooms onto instead). Flipped onto a stack facing the same way, it joins it.'],
      ['Second finger, while carrying', 'Tap other cards to pick them up too, tap empty table or the flip button to turn them over, or twist to turn them.'],
      ['Drag into a hand', 'Cards gather into a pile and slip into the hand when you let go.'],
      ['Searching a stack', 'Hold a card, then tap Close with another finger to take it out onto the table.'],
      ['Hand cards', 'Tap one for its options, or drag it up onto the table.'],
      ['Fold the hand away', 'Tap the hand’s tab: its cards turn face down while it’s folded, so the phone can be passed round.'],
      ['Hold a hand’s tab', 'Rename that hand.'],
      ['Put a deck back in order', 'Tap Gather by Deck in the tools to bring every card home, then open its stack’s options and tap Put in order: the deck’s first card ends up on top.'],
    ],
  },
  {
    title: 'Tables: dice and pieces',
    tips: [
      ['Tap a die', 'Rolls it (all the picked-out dice, if it’s one of them). A coin flips, a spinner spins.'],
      ['Roll while dragging', 'Drag dice, then tap the roll button with another finger: they’re rolled from where they are.'],
      ['Tap a piece', 'Custom art, a token or a playing piece: picks it out. Tap it again for its options. Hold any piece for its options too.'],
      ['Twist with a second finger', 'While holding custom art or a die, turns it.'],
      ['Drag custom art', 'Cards and pieces lying on it come too, unless they’re locked. Turn off Carry what’s on it in its options to move it alone.'],
      ['Counters', 'Tap its − or + to count down or up; tap its number for its options.'],
      ['Timers, tracks and text', 'Tap a timer to start or pause it, a track’s space to move its marker there, or text to change it.'],
      ['Bags', 'Drag from a bag to take out its top thing; hold it a moment first to move the bag. Drop things on it to put them in.'],
      ['Score pad', 'Tap the + under a player’s total to add points (a minus takes them off), their name to change it, or points already written down to change or delete them. Slide up or down on the points to see earlier ones, and drag its bottom-right corner to make it taller or shorter.'],
    ],
  },
  {
    title: 'Tables: picking out and arranging',
    tips: [
      ['Double-tap, then hold the table', 'Draw a loop round cards and pieces to pick them all out. Do it again to add more. It works on a locked board or deck too.'],
      ['Gone too far with the lasso', 'Trace back over the line: it rubs out, and lets go of what it caught.'],
      ['Bottom-left button', 'With one deck picked out, it draws its top card into your hand; with single cards or several decks picked out, or while dragging, it flips them.'],
      ['Start the selection over', 'Tap an empty spot on the table to let go of everything picked out.'],
      ['Drag a picked-out card', 'Moves everything picked out together. Twist with a second finger to turn it all.'],
      ['Aligning', 'Hold anything picked out, then tap Align: line it all up by its left, right, top or bottom edges or its middles, or space it evenly across or down. Locked things stay put.'],
      ['Taking things off the table', 'Cards and custom pieces (art, tokens, dice with your own faces) go to the table’s Trash, in its menu. A message says so, with View to look. Tick some there to put them back, or to delete just those for good.'],
      ['Groups','Picked out together, they can be made a group (Group, in their options): tap any part to pick out all of it, drag one to move it all, and scale it as one. Locked, the group stays put, though each part still works.'],
      ['Locked things', 'Dragging a locked piece or card moves the table instead (a locked deck still gives its top card). Locked custom art, like a board, works like the table under it; hold it for its options.'],
    ],
  },
  {
    title: 'Tables: zones and card spots',
    tips: [
      ['Cards settle in', 'A card dropped in a card spot, or in a zone set to line up cards, settles into place, even with art laid over it.'],
      ['Hold a zone’s name', 'Its options, even when it’s full of cards. A card spot’s name works the same way.'],
      ['Resize a zone', 'Drag its bottom-right corner (unless it’s locked).'],
    ],
  },
];

const IS_PAD = Platform.OS === 'ios' && Platform.isPad;
/** The iPad window's width at most (Shufflevale Pro's), and the room kept above and below it. */
const WINDOW_WIDTH = 600;
const WINDOW_ROOM = 24;

/** Help: the walkthrough again, the app's examples back, and every gesture and tip. */
export default function HelpScreen() {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const { confirmRestore } = useExamples();

  const replayTutorial = () => {
    // The walkthrough starts on the home screen.
    router.back();
    startTour();
  };

  const body = (
    <>
      <View style={styles.actions}>
        <Button label="Replay the Tutorial" variant="primary" onPress={replayTutorial} />
        <Button label="Restore Examples" onPress={confirmRestore} />
        <Text style={styles.note}>Puts the Playing Cards deck, its Solitaire table and the Playground{ONLINE ? ', and Kickstack,' : ''} back as new: brought back if deleted, reset if changed.</Text>
      </View>

      <Text style={styles.heading}>Gestures and tips</Text>
      {TIPS.map((section) => (
        <View key={section.title} style={styles.section}>
          <Text style={styles.sectionTitle}>{section.title}</Text>
          {section.tips.map(([what, does]) => (
            <View key={what} style={styles.tip}>
              <Text style={styles.what}>{what}</Text>
              <Text style={styles.does}>{does}</Text>
            </View>
          ))}
        </View>
      ))}
    </>
  );

  // On iPad: a window in the middle of the screen, like Shufflevale Pro and About. A tap outside it closes it.
  if (IS_PAD) {
    return (
      <View style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={() => router.back()} accessibilityRole="button" accessibilityLabel="Close" />
        <View style={[styles.window, { width: Math.min(WINDOW_WIDTH, width - 48), maxHeight: height - insets.top - insets.bottom - WINDOW_ROOM * 2 }]}>
          {/* Above what scrolls, so Close is always in sight. */}
          <View style={styles.bar}>
            <Text style={styles.title}>Help</Text>
            <Pressable
              onPress={() => router.back()}
              hitSlop={12}
              accessibilityRole="button"
              accessibilityLabel="Close"
              style={({ pressed }) => [styles.close, pressed && { opacity: 0.6 }]}>
              <Text style={styles.closeText}>Close</Text>
            </Pressable>
          </View>
          <ScrollView style={styles.windowScroll} contentContainerStyle={[styles.content, styles.windowContent]}>
            {body}
          </ScrollView>
        </View>
      </View>
    );
  }

  return (
    <ScrollView style={styles.screen} contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 24 }]}>
      {body}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 16, gap: 16 },
  // iPad: the screen dimmed behind the window, which sits in the middle (as for Pro).
  backdrop: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.5)' },
  window: {
    backgroundColor: colors.bg,
    borderRadius: 24,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.25)',
    overflow: 'hidden',
  },
  bar: { alignItems: 'center', justifyContent: 'center', paddingVertical: 16 },
  title: { color: colors.text, fontSize: 17, fontWeight: '600' },
  close: { position: 'absolute', top: 16, right: 18 },
  closeText: { color: colors.accent, fontSize: 17, fontWeight: '600' },
  // Only as tall as what's in it (up to the window's most).
  windowScroll: { flexGrow: 0, flexShrink: 1 },
  windowContent: { paddingHorizontal: 24, paddingTop: 4, paddingBottom: 24 },
  actions: { gap: 10 },
  note: { color: colors.textMuted, fontSize: 13 },
  heading: { color: colors.text, fontSize: 22, fontWeight: '700', marginTop: 8 },
  section: { backgroundColor: colors.surface, borderRadius: 14, padding: 14, gap: 12 },
  sectionTitle: { color: colors.accent, fontSize: 13, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.5 },
  tip: { gap: 2 },
  what: { color: colors.text, fontSize: 15, fontWeight: '600' },
  does: { color: colors.textMuted, fontSize: 14 },
});
