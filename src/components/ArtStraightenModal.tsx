import { Canvas, Group, Image as SkiaImage, Path, Skia, useImage } from '@shopify/react-native-skia';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Modal, PanResponder, StyleSheet, View } from 'react-native';
import type { LayoutChangeEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { cornersOf, warpArt } from '../lib/artWarp';
import { adjustedCorners, homography } from '../lib/cardScan';
import type { Adjust, Quad } from '../lib/cardScan';
import * as haptics from '../lib/haptics';
import { loadUpright } from '../lib/images';
import { ALL_ORIENTATIONS } from '../lib/orientations';
import { colors } from '../theme';
import { Button } from './Button';
import { Text } from './Text';

/** How much of the space the picture fills to begin with: the rest is room for it to grow into. */
const FILL = 0.8;
/** The grid's squares, in points. */
const SQUARE = 32;
/** How far a pinch can zoom in or out from where it starts. */
const MIN_ZOOM = 0.5;
const MAX_ZOOM = 5;
/** A slider's knob. */
const KNOB = 24;
/** How long before a finger leaves a slider (ms) its setting is taken from: as it lifts, it moves a little. */
const LIFT = 90;

const FLAT: Adjust = { rotate: 0, tiltY: 0, tiltX: 0, stretch: 0 };
const SLIDERS: { key: keyof Adjust; label: string }[] = [
  { key: 'rotate', label: 'Rotate' },
  { key: 'tiltY', label: 'Tilt up/down' },
  { key: 'tiltX', label: 'Tilt sideways' },
  { key: 'stretch', label: 'Stretch' },
];

type Picture = { uri: string; width: number; height: number; source: string };
/** How it's drawn: scaled by `s`, the picture's own top-left corner at (tx, ty). */
type View2D = { s: number; tx: number; ty: number };

/** A slider from -1 to 1, its middle marked. Dragged from where it is (not jumped to the finger), so it's fine to set. */
export function Slider({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  const [width, setWidth] = useState(0);
  const [latest] = useState(() => {
    const live = { value: 0, width: 0, from: 0, trail: [] as { t: number; v: number }[], onChange: (() => {}) as (v: number) => void };
    return { set: (next: Partial<typeof live>) => Object.assign(live, next), get: () => live };
  });
  latest.set({ value, width, onChange });
  // Where it was a moment before the finger left (the lift nudges it: see LIFT).
  const settle = () => {
    const { trail, onChange: change } = latest.get();
    const before = trail.filter((s) => s.t <= Date.now() - LIFT);
    if (before.length && trail.length) change(before[before.length - 1].v);
    latest.set({ trail: [] });
  };
  const [responder] = useState(() =>
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => latest.set({ from: latest.get().value, trail: [] }),
      onPanResponderMove: (_, g) => {
        const { from, width: w, trail, onChange: change } = latest.get();
        if (w <= KNOB) return;
        const next = Math.max(-1, Math.min(1, from + (g.dx * 2) / (w - KNOB)));
        const now = Date.now();
        latest.set({ trail: [...trail.filter((s) => s.t > now - 500), { t: now, v: next }] });
        change(next);
      },
      onPanResponderRelease: settle,
      onPanResponderTerminate: settle,
    }),
  );
  const at = ((value + 1) / 2) * Math.max(0, width - KNOB);
  return (
    <View style={styles.row}>
      <Text style={styles.label}>{label}</Text>
      <View
        style={styles.slider}
        onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)}
        accessibilityRole="adjustable"
        accessibilityLabel={label}
        accessibilityValue={{ min: -100, max: 100, now: Math.round(value * 100) }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(e) => onChange(Math.max(-1, Math.min(1, value + (e.nativeEvent.actionName === 'increment' ? 0.05 : -0.05))))}
        {...responder.panHandlers}>
        <View style={styles.track} pointerEvents="none" />
        <View style={[styles.middle, { left: width / 2 - 1 }]} pointerEvents="none" />
        <View style={[styles.knob, { left: at }]} pointerEvents="none" />
      </View>
    </View>
  );
}

/**
 * Straightens custom art by eye: the picture lies over a grid, turned, tilted and stretched by sliders till its lines
 * run true, whatever its shape. Untouched, the picture is used as it is.
 */
export function ArtStraightenModal({ uri, onDone, onCancel }: { uri: string | null; onDone: (uri: string) => void; onCancel: () => void }) {
  const insets = useSafeAreaInsets();
  const [picture, setPicture] = useState<Picture | null>(null);
  const [adjust, setAdjust] = useState<Adjust>(FLAT);
  const [view, setView] = useState<View2D | null>(null);
  const [area, setArea] = useState<{ w: number; h: number } | null>(null);
  const [saving, setSaving] = useState(false);
  const shown = picture && picture.source === uri ? picture : null;
  const image = useImage(shown?.uri ?? null);

  useEffect(() => {
    if (!uri) return;
    let canceled = false;
    loadUpright(uri)
      .then((p) => {
        if (canceled) return;
        setPicture({ ...p, source: uri });
        setAdjust(FLAT);
        setView(null);
      })
      .catch((e) => !canceled && Alert.alert('Could not open the picture', String(e)));
    return () => {
      canceled = true;
    };
  }, [uri]);

  // Fitted into the middle of the space, with room round it, unless it's been pinched or moved.
  const fit = shown && area ? Math.min((area.w * FILL) / shown.width, (area.h * FILL) / shown.height) : 0;
  const at: View2D | null = view ?? (shown && area ? { s: fit, tx: (area.w - shown.width * fit) / 2, ty: (area.h - shown.height * fit) / 2 } : null);

  // One finger moves the picture over the grid; two zoom it too. The handlers are made once, reading the latest.
  const [latest] = useState(() => {
    const live = {
      at: null as View2D | null,
      fit: 0,
      start: null as View2D | null,
      origin: { x: 0, y: 0 },
      from: { x: 0, y: 0 },
      /** The fingers' gap and midpoint as a pinch began (null: not pinching). */
      pinch: null as { d: number; mid: { x: number; y: number } } | null,
    };
    return { set: (next: Partial<typeof live>) => Object.assign(live, next), get: () => live };
  });
  latest.set({ at, fit });

  const [responder] = useState(() =>
    PanResponder.create({
      onStartShouldSetPanResponder: (e) => {
        const { locationX: x, locationY: y, pageX, pageY } = e.nativeEvent;
        latest.set({ origin: { x: pageX - x, y: pageY - y }, start: latest.get().at, from: { x: 0, y: 0 }, pinch: null });
        return true;
      },
      onPanResponderTerminationRequest: () => false,
      onPanResponderMove: (e, g) => {
        const { at: v, start, origin, pinch, from, fit: f } = latest.get();
        if (!v || !start) return;
        const touches = e.nativeEvent.touches;
        if (touches.length >= 2) {
          const a = { x: touches[0].pageX - origin.x, y: touches[0].pageY - origin.y };
          const b = { x: touches[1].pageX - origin.x, y: touches[1].pageY - origin.y };
          const d = Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
          const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
          if (!pinch) return void latest.set({ start: v, pinch: { d, mid } });
          const s = Math.min(f * MAX_ZOOM, Math.max(f * MIN_ZOOM, (start.s * d) / pinch.d));
          const px = (pinch.mid.x - start.tx) / start.s;
          const py = (pinch.mid.y - start.ty) / start.s;
          return setView({ s, tx: mid.x - px * s, ty: mid.y - py * s });
        }
        // A finger lifted from a pinch: the drag starts over from here, so the picture doesn't jump.
        if (pinch) return void latest.set({ start: v, from: { x: g.dx, y: g.dy }, pinch: null });
        setView({ ...start, tx: start.tx + g.dx - from.x, ty: start.ty + g.dy - from.y });
      },
    }),
  );

  const onScreen = (p: { x: number; y: number }) => ({ x: p.x * (at?.s ?? 1) + (at?.tx ?? 0), y: p.y * (at?.s ?? 1) + (at?.ty ?? 0) });
  const whole = shown ? { x: 0, y: 0, w: shown.width, h: shown.height } : null;
  const corners = shown ? adjustedCorners(shown.width, shown.height, adjust) : null;
  // The picture, stretched from its own rectangle to where its corners now are on screen.
  const matrix = whole && corners && at ? Skia.Matrix(homography(cornersOf(whole), corners.map(onScreen) as Quad)) : null;
  // The grid, over the whole space, one line through its middle each way.
  const grid = Skia.PathBuilder.Make();
  if (area) {
    for (let x = (area.w / 2) % SQUARE; x < area.w; x += SQUARE) grid.moveTo(x, 0).lineTo(x, area.h);
    for (let y = (area.h / 2) % SQUARE; y < area.h; y += SQUARE) grid.moveTo(0, y).lineTo(area.w, y);
  }
  const lines = grid.build();
  const changed = SLIDERS.some(({ key }) => adjust[key] !== 0);

  const use = async () => {
    if (!shown || !corners || !uri) return;
    // Untouched: the picture as it was, not saved over again.
    if (!changed) return onDone(uri);
    setSaving(true);
    try {
      // What's saved is just big enough to take in all of it.
      const xs = corners.map((p) => p.x);
      const ys = corners.map((p) => p.y);
      const x = Math.min(...xs);
      const y = Math.min(...ys);
      onDone(await warpArt(shown.uri, shown, corners, { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y }));
    } catch (e) {
      Alert.alert('Could not straighten the picture', String(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal visible={uri !== null} animationType="slide" presentationStyle="fullScreen" supportedOrientations={ALL_ORIENTATIONS} onRequestClose={onCancel}>
      <View style={[styles.screen, { paddingTop: insets.top + 8 }]}>
        <Text style={styles.title}>Straighten</Text>

        <View style={styles.area} onLayout={(e: LayoutChangeEvent) => setArea({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}>
          {shown && image && matrix ? (
            // (Touches land on this, the whole space; nothing inside takes them.)
            <View style={StyleSheet.absoluteFill} {...responder.panHandlers}>
              <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
                <Group matrix={matrix}>
                  <SkiaImage image={image} x={0} y={0} width={shown.width} height={shown.height} fit="fill" />
                </Group>
                {/* Light over dark, so the lines show on any picture. */}
                <Path path={lines} color="rgba(0,0,0,0.35)" style="stroke" strokeWidth={2} />
                <Path path={lines} color="rgba(255,255,255,0.55)" style="stroke" strokeWidth={0.75} />
              </Canvas>
            </View>
          ) : (
            <ActivityIndicator color={colors.accent} size="large" />
          )}
        </View>

        <View>
          {SLIDERS.map(({ key, label }) => (
            <Slider key={key} label={label} value={adjust[key]} onChange={(v) => setAdjust((a) => ({ ...a, [key]: v }))} />
          ))}
        </View>

        <View style={[styles.actions, { paddingBottom: insets.bottom + 12 }]}>
          <Button label="Cancel" onPress={onCancel} disabled={saving} style={{ flex: 1 }} />
          <Button
            label="Reset"
            onPress={() => {
              setAdjust(FLAT);
              setView(null);
              haptics.tick();
            }}
            disabled={saving || (!changed && !view)}
            style={{ flex: 1 }}
          />
          <Button label={saving ? 'Saving…' : 'Use picture'} variant="primary" onPress={use} disabled={saving || !shown} style={{ flex: 1.4 }} />
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg, paddingHorizontal: 16, gap: 10 },
  title: { color: colors.text, fontSize: 22, fontWeight: '700' },
  area: { flex: 1, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  label: { color: colors.textMuted, fontSize: 14, width: 96 },
  slider: { flex: 1, height: 40, justifyContent: 'center' },
  track: { height: 4, borderRadius: 2, backgroundColor: colors.surface },
  middle: { position: 'absolute', width: 2, height: 12, top: 14, backgroundColor: colors.textMuted },
  knob: { position: 'absolute', width: KNOB, height: KNOB, top: (40 - KNOB) / 2, borderRadius: KNOB / 2, backgroundColor: colors.accent },
  actions: { flexDirection: 'row', gap: 10 },
});
