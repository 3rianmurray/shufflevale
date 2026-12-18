import { Canvas, Circle, Group, Image as SkiaImage, Path, Skia, useImage } from '@shopify/react-native-skia';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Modal, PanResponder, StyleSheet, View } from 'react-native';
import type { LayoutChangeEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { cornersOf, warpArt } from '../lib/artWarp';
import type { Frame } from '../lib/artWarp';
import { homography, keepsShape } from '../lib/cardScan';
import type { Quad } from '../lib/cardScan';
import * as haptics from '../lib/haptics';
import { loadUpright } from '../lib/images';
import { ALL_ORIENTATIONS } from '../lib/orientations';
import { colors } from '../theme';
import { Button } from './Button';
import { Text } from './Text';

/** How near a finger must land to a corner, or to a side's grip, to pick it up. */
const GRAB = 44;
/** The corner handles' size, and a side grip's length and thickness. */
const HANDLE = 26;
const GRIP = 34;
const GRIP_THICK = 7;
/** How much of the space the picture fills to begin with: the rest is room to drag its corners out into. */
const FILL = 0.76;
/** The grid's squares, in points. */
const SQUARE = 32;
/** How small the frame can be made, in points. */
const LEAST = 60;
/** How far a pinch can zoom in or out from where it starts. */
const MIN_ZOOM = 0.5;
const MAX_ZOOM = 5;

type Picture = { uri: string; width: number; height: number; source: string };
/** What's been done to it: its corners and the kept frame, in the picture's pixels. */
type Shape = { corners: Quad; frame: Frame };
/** How that's drawn: scaled by `s`, the picture's own top-left corner at (tx, ty). */
type View2D = { s: number; tx: number; ty: number };
/** A side of the frame: 0 top, 1 right, 2 bottom, 3 left. */
type Held = { corner: number } | { side: number } | null;

const whole = (p: { width: number; height: number }): Frame => ({ x: 0, y: 0, w: p.width, h: p.height });

/**
 * Straightens custom art by eye: the picture lies over a grid, its corners dragged till its lines run true, inside a
 * frame (sized by its sides) that sets what's kept. Untouched, the picture is used as it is.
 */
export function ArtStraightenModal({ uri, onDone, onCancel }: { uri: string | null; onDone: (uri: string) => void; onCancel: () => void }) {
  const insets = useSafeAreaInsets();
  const [picture, setPicture] = useState<Picture | null>(null);
  const [shape, setShape] = useState<Shape | null>(null);
  const [view, setView] = useState<View2D | null>(null);
  const [area, setArea] = useState<{ w: number; h: number } | null>(null);
  const [held, setHeld] = useState<Held>(null);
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
        setShape({ corners: cornersOf(whole(p)), frame: whole(p) });
        setView(null);
      })
      .catch((e) => !canceled && Alert.alert('Could not open the picture', String(e)));
    return () => {
      canceled = true;
    };
  }, [uri]);

  // Fitted into the middle of the space, with room round it, unless it's been pinched.
  const fit = shown && area ? Math.min((area.w * FILL) / shown.width, (area.h * FILL) / shown.height) : 0;
  const at: View2D | null = view ?? (shown && area ? { s: fit, tx: (area.w - shown.width * fit) / 2, ty: (area.h - shown.height * fit) / 2 } : null);

  // The handlers are made once, reading the latest of what they need.
  const [latest] = useState(() => {
    const live = {
      shape: null as Shape | null,
      at: null as View2D | null,
      fit: 0,
      held: null as Held,
      mode: 'none' as 'none' | 'hold' | 'pinch',
      from: null as Shape | null,
      origin: { x: 0, y: 0 },
      start: null as View2D | null,
      pinch: { d: 1, mid: { x: 0, y: 0 } },
    };
    return { set: (next: Partial<typeof live>) => Object.assign(live, next), get: () => live };
  });
  latest.set({ shape, at, fit });

  const [responder] = useState(() =>
    PanResponder.create({
      onStartShouldSetPanResponder: (e) => {
        const { shape: q, at: v } = latest.get();
        if (!q || !v) return false;
        const { locationX: x, locationY: y, pageX, pageY } = e.nativeEvent;
        const near = (p: { x: number; y: number }) => Math.hypot(p.x * v.s + v.tx - x, p.y * v.s + v.ty - y);
        // A corner first (it may lie on the frame); then a side's grip.
        const corners = q.corners.map(near);
        const sides = cornersOf(q.frame).map((a, i, all) => {
          const b = all[(i + 1) % 4];
          return near({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
        });
        const corner = corners.indexOf(Math.min(...corners));
        const side = sides.indexOf(Math.min(...sides));
        const next: Held = corners[corner] <= GRAB && corners[corner] <= sides[side] ? { corner } : sides[side] <= GRAB ? { side } : null;
        latest.set({ origin: { x: pageX - x, y: pageY - y }, start: v, from: q, held: next, mode: next ? 'hold' : 'none' });
        return true;
      },
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        if (!latest.get().held) return;
        setHeld(latest.get().held);
        haptics.lift();
      },
      onPanResponderMove: (e, g) => {
        const live = latest.get();
        const { shape: q, at: v, from, origin } = live;
        if (!q || !v || !from) return;
        const touches = e.nativeEvent.touches;
        if (touches.length >= 2) {
          const a = { x: touches[0].pageX - origin.x, y: touches[0].pageY - origin.y };
          const b = { x: touches[1].pageX - origin.x, y: touches[1].pageY - origin.y };
          const d = Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
          const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
          // A second finger: what was held stays where it got to, and the pinch starts from here.
          if (live.mode !== 'pinch') {
            setHeld(null);
            latest.set({ mode: 'pinch', held: null, start: v, pinch: { d, mid } });
            return;
          }
          const start = live.start!;
          const s = Math.min(live.fit * MAX_ZOOM, Math.max(live.fit * MIN_ZOOM, (start.s * d) / live.pinch.d));
          const px = (live.pinch.mid.x - start.tx) / start.s;
          const py = (live.pinch.mid.y - start.ty) / start.s;
          setView({ s, tx: mid.x - px * s, ty: mid.y - py * s });
          return;
        }
        if (live.mode !== 'hold' || !live.held) return;
        const dx = g.dx / v.s;
        const dy = g.dy / v.s;
        if ('corner' in live.held) {
          const i = live.held.corner;
          const corners = from.corners.map((p, n) => (n === i ? { x: p.x + dx, y: p.y + dy } : p)) as Quad;
          // (Never folded over or flattened: it just stops there.)
          if (keepsShape(corners,(LEAST / v.s) ** 2 / 4)) setShape({ ...q, corners });
        } else {
          const least = LEAST / v.s;
          let { x, y, w, h } = from.frame;
          const side = live.held.side;
          if (side === 0) {
            const move = Math.min(dy, h - least);
            y += move;
            h -= move;
          } else if (side === 1) w = Math.max(least, w + dx);
          else if (side === 2) h = Math.max(least, h + dy);
          else {
            const move = Math.min(dx, w - least);
            x += move;
            w -= move;
          }
          setShape({ ...q, frame: { x, y, w, h } });
        }
      },
      onPanResponderRelease: () => {
        if (latest.get().held) haptics.drop();
        setHeld(null);
        latest.set({ mode: 'none', held: null });
      },
      onPanResponderTerminate: () => {
        setHeld(null);
        latest.set({ mode: 'none', held: null });
      },
    }),
  );

  const onScreen = (p: { x: number; y: number }) => ({ x: p.x * (at?.s ?? 1) + (at?.tx ?? 0), y: p.y * (at?.s ?? 1) + (at?.ty ?? 0) });

  // The picture, stretched from its own rectangle to where its corners are on screen.
  const matrix =
    shown && shape && at ? Skia.Matrix(homography(cornersOf(whole(shown)), shape.corners.map(onScreen) as Quad)) : null;
  // The grid, over the whole space, one line through its middle each way.
  const grid = Skia.PathBuilder.Make();
  if (area) {
    for (let x = (area.w / 2) % SQUARE; x < area.w; x += SQUARE) grid.moveTo(x, 0).lineTo(x, area.h);
    for (let y = (area.h / 2) % SQUARE; y < area.h; y += SQUARE) grid.moveTo(0, y).lineTo(area.w, y);
  }
  const lines = grid.build();
  // The kept frame, everything outside it shaded, and a grip in the middle of each side.
  const box = shape ? { ...onScreen(shape.frame), w: shape.frame.w * (at?.s ?? 1), h: shape.frame.h * (at?.s ?? 1) } : null;
  const outline = Skia.PathBuilder.Make();
  const shade = Skia.PathBuilder.Make();
  if (box && area) {
    outline.addRect(Skia.XYWHRect(box.x, box.y, box.w, box.h));
    shade.addRect(Skia.XYWHRect(0, 0, area.w, area.h)).addRect(Skia.XYWHRect(box.x, box.y, box.w, box.h));
    shade.setFillType(1); // even-odd: the frame is a hole in the shading
  }
  const grips = box
    ? [
        { x: box.x + box.w / 2 - GRIP / 2, y: box.y - GRIP_THICK / 2, w: GRIP, h: GRIP_THICK },
        { x: box.x + box.w - GRIP_THICK / 2, y: box.y + box.h / 2 - GRIP / 2, w: GRIP_THICK, h: GRIP },
        { x: box.x + box.w / 2 - GRIP / 2, y: box.y + box.h - GRIP_THICK / 2, w: GRIP, h: GRIP_THICK },
        { x: box.x - GRIP_THICK / 2, y: box.y + box.h / 2 - GRIP / 2, w: GRIP_THICK, h: GRIP },
      ]
    : [];

  const changed =
    !!shown && !!shape && JSON.stringify(shape) !== JSON.stringify({ corners: cornersOf(whole(shown)), frame: whole(shown) });

  const use = async () => {
    if (!shown || !shape || !uri) return;
    // Untouched: the picture as it was, not saved over again.
    if (!changed) return onDone(uri);
    setSaving(true);
    try {
      onDone(await warpArt(shown.uri, shown, shape.corners, shape.frame));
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
        <Text style={styles.help}>Drag the corners to line it up with the grid, and the sides to trim it. Pinch to zoom.</Text>

        <View style={styles.area} onLayout={(e: LayoutChangeEvent) => setArea({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}>
          {shown && image && shape && matrix ? (
            // (Touches land on this, the whole space; nothing inside takes them.)
            <View style={StyleSheet.absoluteFill} {...responder.panHandlers}>
              <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
                <Group matrix={matrix}>
                  <SkiaImage image={image} x={0} y={0} width={shown.width} height={shown.height} fit="fill" />
                </Group>
                <Path path={shade.build()} color="rgba(0,0,0,0.55)" />
                {/* Light over dark, so the lines show on any picture. */}
                <Path path={lines} color="rgba(0,0,0,0.35)" style="stroke" strokeWidth={2} />
                <Path path={lines} color="rgba(255,255,255,0.55)" style="stroke" strokeWidth={0.75} />
                <Path path={outline.build()} color={colors.accent} style="stroke" strokeWidth={2} />
                {grips.map((r, i) => (
                  <Path key={i} path={Skia.PathBuilder.Make().addRRect(Skia.RRectXY(Skia.XYWHRect(r.x, r.y, r.w, r.h), 3.5, 3.5)).build()} color={colors.accent} />
                ))}
                {shape.corners.map((p, i) => {
                  const s = onScreen(p);
                  const on = !!held && 'corner' in held && held.corner === i;
                  return (
                    <Group key={i}>
                      <Circle cx={s.x} cy={s.y} r={HANDLE / 2} color={on ? colors.accent : 'rgba(224,179,84,0.35)'} />
                      <Circle cx={s.x} cy={s.y} r={HANDLE / 2} color={colors.accent} style="stroke" strokeWidth={2} />
                    </Group>
                  );
                })}
              </Canvas>
            </View>
          ) : (
            <ActivityIndicator color={colors.accent} size="large" />
          )}
        </View>

        <View style={[styles.actions, { paddingBottom: insets.bottom + 12 }]}>
          <Button label="Cancel" onPress={onCancel} disabled={saving} style={{ flex: 1 }} />
          <Button
            label="Reset"
            onPress={() => {
              if (!shown) return;
              setShape({ corners: cornersOf(whole(shown)), frame: whole(shown) });
              setView(null);
              haptics.tick();
            }}
            disabled={saving || (!changed && !view)}
            style={{ flex: 1 }}
          />
          <Button label={saving ? 'Saving…' : 'Use picture'} variant="primary" onPress={use} disabled={saving || !shape} style={{ flex: 1.4 }} />
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg, paddingHorizontal: 16, gap: 10 },
  title: { color: colors.text, fontSize: 22, fontWeight: '700' },
  help: { color: colors.textMuted, fontSize: 14 },
  area: { flex: 1, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  actions: { flexDirection: 'row', gap: 10 },
});
