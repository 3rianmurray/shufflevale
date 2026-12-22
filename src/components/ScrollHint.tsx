import { LinearGradient } from 'expo-linear-gradient';
import { SymbolView } from 'expo-symbols';
import { StyleSheet, View } from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';

import { colors } from '../theme';

const FADE = 30;

/**
 * A quiet sign there's more past an edge of something that scrolls, in place of a scroll bar: the panel's color
 * fading in over its edge, with a small chevron on it. It never takes a touch. Placed by `style` (its left, top and width).
 */
export function ScrollHint({ edge, color = 'rgba(8,18,26,0.96)', style }: { edge: 'top' | 'bottom'; color?: string; style: StyleProp<ViewStyle> }) {
  const clear = 'rgba(8,18,26,0)';
  return (
    <View pointerEvents="none" style={[styles.box, edge === 'top' ? styles.top : styles.bottom, style]}>
      <LinearGradient colors={edge === 'top' ? [color, clear] : [clear, color]} style={StyleSheet.absoluteFill} />
      <SymbolView
        name={{ ios: edge === 'top' ? 'chevron.compact.up' : 'chevron.compact.down', android: edge === 'top' ? 'keyboard_arrow_up' : 'keyboard_arrow_down', web: edge === 'top' ? 'keyboard_arrow_up' : 'keyboard_arrow_down' }}
        size={16}
        tintColor={colors.textMuted}
        style={edge === 'top' ? styles.chevronTop : styles.chevronBottom}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  box: { position: 'absolute', height: FADE, alignItems: 'center', zIndex: 2, overflow: 'hidden' },
  top: { justifyContent: 'flex-start' },
  bottom: { justifyContent: 'flex-end' },
  chevronTop: { width: 20, height: 14, marginTop: 2, opacity: 0.8 },
  chevronBottom: { width: 20, height: 14, marginBottom: 2, opacity: 0.8 },
});

/** How tall the fade is, for placing it along a panel's bottom edge. */
export const SCROLL_HINT_H = FADE;
