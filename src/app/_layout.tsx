import { DarkTheme, Stack, ThemeProvider } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { Platform } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { BusyOverlay } from '../components/BusyOverlay';
import { NamePrompt } from '../components/NamePrompt';
import { OnlineBridge } from '../components/Online';
import { ONLINE } from '../lib/online/config';
import { TipToast } from '../components/TipToast';
import { TourOverlay } from '../components/TourOverlay';
import { UndoBar } from '../components/UndoBar';
import { DecksProvider } from '../lib/DecksContext';
import { lockPhonePortrait } from '../lib/phoneOrientation';
import { startPro } from '../lib/pro';
import { colors } from '../theme';

/**
 * The navigator's own colors: dark, as the app is. Its default (light) theme paints what's behind the screens, which
 * showed as white at a screen's rounded corners while it slid in or out.
 */
const NAV_THEME = {
  ...DarkTheme,
  colors: { ...DarkTheme.colors, background: colors.bg, card: colors.bg, text: colors.text, primary: colors.accent, border: colors.bg },
};

const IS_PAD = Platform.OS === 'ios' && Platform.isPad;

export default function RootLayout() {
  // The App Store, for Shufflevale Pro: its price, and whether it's owned (see lib/pro).
  useEffect(() => {
    void startPro();
    // An iPhone starts upright; only a table turns (see sandbox/[id]).
    lockPhonePortrait();
  }, []);
  return (
    // For swipeable rows (see SwipeRow).
    // The app's dark background right at the root, so nothing light shows round a screen's corners as it slides.
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: colors.bg }}>
      <ThemeProvider value={NAV_THEME}>
      <DecksProvider>
        <StatusBar style="light" />
        <Stack
          screenOptions={{
            headerStyle: { backgroundColor: colors.bg },
            headerTintColor: colors.text,
            headerShadowVisible: false,
            contentStyle: { backgroundColor: colors.bg },
            // Just the back arrow, not the previous screen's title (e.g. "Shufflevale"), which crowded the header.
            headerBackButtonDisplayMode: 'minimal',
          }}
        >
          {/* The logo stands in for a title (see index). */}
          <Stack.Screen name="index" options={{ title: 'Shufflevale', headerTitle: () => null }} />
          {/* No swipe-back: dragging a card to reorder it would leave the screen instead (see play/[id]). */}
          <Stack.Screen name="deck/[id]" options={{ title: 'Edit Deck', gestureEnabled: false }} />
          {/*
          Swipe-back is off while playing: since iOS 26 it works from anywhere on screen, so dragging a card sideways
          would leave the table. The table draws its own top bar (with a back button) over the felt, so no header.
        */}
          <Stack.Screen
            name="play/[id]"
            options={{ headerShown: false, gestureEnabled: false }}
          />
          <Stack.Screen
            name="session/[id]"
            options={{ headerShown: false, gestureEnabled: false }}
          />
          <Stack.Screen name="sandbox/new" options={{ title: 'New Table' }} />
          {/* On iPad, Help and About are each a window in the middle of the screen; on iPhone, their own screens. */}
          <Stack.Screen
            name="help"
            options={
              IS_PAD
                ? { title: 'Help', presentation: 'transparentModal', animation: 'fade', headerShown: false, contentStyle: { backgroundColor: 'transparent' } }
                : { title: 'Help' }
            }
          />
          <Stack.Screen
            name="about"
            options={
              IS_PAD
                ? { title: 'About', presentation: 'transparentModal', animation: 'fade', headerShown: false, contentStyle: { backgroundColor: 'transparent' } }
                : { title: 'About' }
            }
          />
          {/*
            On iPad its own card over the screen, as tall as it needs up to nearly the whole height, either way up (iPad's
            form sheet is a fixed size, whatever detents it's given, and cut the screen off); on iPhone, the whole screen.
          */}
          <Stack.Screen
            name="pro"
            options={
              IS_PAD
                ? { title: 'Pro', presentation: 'transparentModal', animation: 'fade', headerShown: false, contentStyle: { backgroundColor: 'transparent' } }
                : { title: 'Pro', presentation: 'modal' }
            }
          />
          {/* A Shufflevale file opened in the app from elsewhere (see +native-intent). */}
          <Stack.Screen name="open" options={{ title: 'Open File', presentation: 'modal' }} />
          {/* An invite to an online table: it goes straight on to it. */}
          <Stack.Screen name="join/[code]" options={{ headerShown: false, animation: 'none' }} />
          <Stack.Screen name="duplicates" options={{ title: 'Duplicate Decks' }} />
          {/* Its own top bar, and sideways swipes there move cards and the camera, not the screen. */}
          <Stack.Screen name="sandbox/[id]" options={{ headerShown: false, gestureEnabled: false }} />
        </Stack>
        {/* The walkthrough, over every screen. */}
        <TourOverlay />
        {/* The prompt for naming things, over every screen. */}
        <NamePrompt />
        {/* Now-and-then tips, over every screen. */}
        <TipToast />
        {/* Undo, for a moment after an import changed something or decks were merged, over every screen. */}
        <UndoBar />
        {/* Backing up or opening a big file, over every screen. */}
        <BusyOverlay />
        {ONLINE ? <OnlineBridge /> : null}
      </DecksProvider>
      </ThemeProvider>
    </GestureHandlerRootView>
  );
}
