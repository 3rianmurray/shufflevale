import { Image, Pressable, StyleSheet, View } from 'react-native';

import { FREE_CARD_LIMIT } from '../lib/limits';
import { colors } from '../theme';
import { Text } from './Text';

/** The logo's width over its height (assets/wordmark.png). */
const WORDMARK_RATIO = 874 / 158;

/** The Shufflevale logo, `height` tall. */
export function Wordmark({ height }: { height: number }) {
  return (
    <Image
      source={require('../../assets/wordmark.png')}
      style={{ height, width: height * WORDMARK_RATIO }}
      resizeMode="contain"
      accessibilityRole="image"
      accessibilityLabel="Shufflevale"
      accessibilityIgnoresInvertColors
    />
  );
}

/** A gold PRO pill: a button when given `onPress` (the home screen's, to the Pro screen), else just a mark. */
export function ProPill({ onPress, big }: { onPress?: () => void; big?: boolean }) {
  const pill = (
    <View style={[styles.pill, big && styles.pillBig]}>
      <Text style={[styles.pillText, big && styles.pillTextBig]}>PRO</Text>
    </View>
  );
  if (!onPress) return pill;
  return (
    <Pressable onPress={onPress} hitSlop={10} accessibilityRole="button" accessibilityLabel="Shufflevale Pro" style={({ pressed }) => pressed && { opacity: 0.7 }}>
      {pill}
    </Pressable>
  );
}

/** How many of the free version's cards are used, as a bar; with `onPress`, "Go unlimited" leads to the Pro screen. */
export function CardMeter({ used, onPress }: { used: number; onPress?: () => void }) {
  const shown = Math.min(used, FREE_CARD_LIMIT);
  const body = (
    <>
      <View style={styles.meterTop}>
        <Text style={styles.meterText}>{`${shown} of ${FREE_CARD_LIMIT} free cards${onPress ? '' : ' used'}`}</Text>
        {onPress ? <Text style={styles.meterLink}>Go unlimited ›</Text> : null}
      </View>
      <View style={styles.track}>
        <View style={[styles.fill, { width: `${(shown / FREE_CARD_LIMIT) * 100}%` }]} />
      </View>
    </>
  );
  if (!onPress) return <View style={styles.meter}>{body}</View>;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${shown} of ${FREE_CARD_LIMIT} free cards used. Shufflevale Pro`}
      style={({ pressed }) => [styles.meter, pressed && { opacity: 0.8 }]}>
      {body}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pill: { backgroundColor: colors.accent, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3 },
  pillBig: { paddingHorizontal: 14, paddingVertical: 5 },
  pillText: { color: colors.accentText, fontSize: 13, fontWeight: '800', letterSpacing: 0.5 },
  pillTextBig: { fontSize: 17 },
  meter: {
    alignSelf: 'stretch',
    backgroundColor: colors.surface,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  meterTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  meterText: { color: colors.text, fontSize: 14 },
  meterLink: { color: colors.accent, fontSize: 13, fontWeight: '600' },
  track: { height: 5, borderRadius: 3, backgroundColor: colors.surfaceRaised, marginTop: 10, overflow: 'hidden' },
  fill: { height: 5, borderRadius: 3, backgroundColor: colors.accent },
});
