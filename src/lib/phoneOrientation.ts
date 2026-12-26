import { useFocusEffect } from 'expo-router';
import * as ScreenOrientation from 'expo-screen-orientation';
import { useCallback } from 'react';
import { Dimensions, Platform } from 'react-native';

/**
 * iPhone holds portrait everywhere except a table (see sandbox/[id]), which turns to landscape. The app allows both
 * landscapes in its native config so a table can use them; this locks the rest back to portrait. An iPad turns freely.
 */
const PHONE = Platform.OS === 'ios' && !Platform.isPad;

export function lockPhonePortrait() {
  if (!PHONE) return;
  void ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP).catch(() => {});
}

export function unlockPhone() {
  if (!PHONE) return;
  void ScreenOrientation.unlockAsync().catch(() => {});
}

/** How long leaving waits, at most, for the screen to have turned upright. */
const UPRIGHT_WAIT_MS = 800;
let leaving = false;

/**
 * Leaves a table (`go`), turned upright first if it's on its side: the screen turning while the table slides away
 * can leave it stuck halfway, stretched across the screen. Upright already (or on iPad), it goes at once. A second
 * press meanwhile does nothing.
 */
export function uprightThen(go: () => void) {
  const { width, height } = Dimensions.get('window');
  if (!PHONE || width <= height) return go();
  if (leaving) return;
  leaving = true;
  let sub: { remove: () => void } | null = null;
  const finish = () => {
    if (!leaving) return;
    leaving = false;
    sub?.remove();
    clearTimeout(timer);
    // (A moment for the table to settle the new way up.)
    setTimeout(go, 60);
  };
  sub = Dimensions.addEventListener('change', ({ window }) => {
    if (window.width <= window.height) finish();
  });
  const timer = setTimeout(finish, UPRIGHT_WAIT_MS);
  lockPhonePortrait();
}

/** Lets the screen turn to landscape while it's focused, and holds it portrait again once something is pushed over it. */
export function useTurnableScreen() {
  useFocusEffect(
    useCallback(() => {
      unlockPhone();
      return () => lockPhonePortrait();
    }, []),
  );
}
