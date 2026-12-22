import { BlurMask, Canvas, Image as SkiaImage, Oval, Shadow, useImage } from '@shopify/react-native-skia';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Modal, PanResponder, StyleSheet, View } from 'react-native';
import type { LayoutChangeEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import * as haptics from '../lib/haptics';
import { hasTransparency, loadUpright } from '../lib/images';
import { ALL_ORIENTATIONS } from '../lib/orientations';
import { PIECE_SIZE, STANDEE_MAX_H, STANDEE_MIN_H, standeeFrame } from '../lib/sandbox';
import type { StandeeFigure, TablePiece } from '../lib/sandbox';
import { cutOut } from '../lib/subjectLift';
import { colors } from '../theme';
import { Slider } from './ArtStraightenModal';
import { Button } from './Button';
import { CameraTurnContext, StandeeLookContext, TablePieceView } from './TablePieceView';
import { Text } from './Text';

/** A standee to set up: its picture (and what it was cut out of, if it was), its base, and how it stands now. */
export interface StandeeEdit {
  uri: string;
  original?: string;
  base: TablePiece;
  figure?: StandeeFigure;
  /** A picture just chosen: made upright, and cut out of its background first where it can be. */
  fresh?: boolean;
}

/** What's chosen: the picture (cut out or not), what it was cut out of (to put back later), and how it stands. */
export interface StandeeResult {
  uri: string;
  original?: string;
  figure: StandeeFigure;
}

/** How far a figure's feet can be from its base's middle (shares of the base's width). */
const FEET_REACH = 0.5;
/** A figure's height and the size slider's setting (-1 to 1), each from the other: evenly from smallest to biggest, by ratio. */
const SPAN = Math.log(STANDEE_MAX_H / STANDEE_MIN_H);
const toSlider = (h: number) => (2 * Math.log(h / STANDEE_MIN_H)) / SPAN - 1;
const fromSlider = (v: number) => STANDEE_MIN_H * Math.exp(((v + 1) / 2) * SPAN);
const clampH = (h: number) => Math.min(STANDEE_MAX_H, Math.max(STANDEE_MIN_H, h));
const clampFeet = (v: number) => Math.min(FEET_REACH, Math.max(-FEET_REACH, v));
const round = (v: number) => Math.round(v * 1000) / 1000;

/**
 * A standee made or changed in one place: its picture standing on its base, as it'll look on the table. A finger
 * moves it on its base, two (or the slider) size it; it's cut out of its background (a new picture is, to begin
 * with, where this iPhone can) or put back as it was.
 */
export function StandeeModal({
  edit,
  look = { base: 1, figure: 1 },
  canCut,
  onDone,
  onCancel,
}: {
  edit: StandeeEdit | null;
  /** How its table's standees are seen (see standeeLook), so it's shown as it'll look there. */
  look?: { base: number; figure: number };
  /** Whether pictures can be cut out here (and the player may). */
  canCut: boolean;
  onDone: (r: StandeeResult) => void;
  onCancel: () => void;
}) {
  const insets = useSafeAreaInsets();
  const [uri, setUri] = useState<string | null>(null);
  const [original, setOriginal] = useState<string | undefined>(undefined);
  const [figure, setFigure] = useState<StandeeFigure>({});
  const [busy, setBusy] = useState(false);
  const [area, setArea] = useState<{ w: number; h: number } | null>(null);
  const picture = useImage(uri);
  const ratio = picture ? picture.width() / Math.max(1, picture.height()) : undefined;

  /** The subject of `from`, cut out (and `from` kept to put back); `quiet`, nothing said if there's none. */
  const cut = async (from: string, quiet = false) => {
    setBusy(true);
    try {
      const lifted = await cutOut(from);
      if (lifted) {
        setOriginal(from);
        setUri(lifted.uri);
        haptics.success();
      } else if (!quiet) {
        haptics.warn();
        Alert.alert('Nothing to cut out', 'No shape stood out from the background. A plain, contrasting background helps.');
      }
    } finally {
      setBusy(false);
    }
  };

  // Each standee starts as it is (a picture just chosen: none shown till it's ready, below).
  const [shownFor, setShownFor] = useState<StandeeEdit | null>(null);
  if (edit !== shownFor) {
    setShownFor(edit);
    if (edit) {
      setOriginal(edit.original);
      setFigure(edit.figure ?? {});
      setUri(edit.fresh ? null : edit.uri);
      setBusy(!!edit.fresh);
    }
  }

  useEffect(() => {
    if (!edit?.fresh) return;
    let canceled = false;
    // A picture just chosen: upright first (as it's shown), then cut out unless it's see-through already.
    (async () => {
      const upright = await loadUpright(edit.uri);
      if (canceled) return;
      setUri(upright.uri);
      const see = await hasTransparency(upright.uri);
      if (canceled) return;
      setBusy(false);
      if (canCut && !see) await cut(upright.uri, true);
    })().catch((e) => {
      if (canceled) return;
      setBusy(false);
      Alert.alert('Could not open the picture', String(e));
    });
    return () => {
      canceled = true;
    };
    // (Started over for each standee, not as what it can do changes.)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [edit]);

  // The base: as big as leaves room above it for the figure, low in the space.
  const S = area ? Math.min(area.w * 0.38, area.h / 3.4) : 0;
  const mid = area ? { x: area.w / 2, y: area.h * 0.74 } : { x: 0, y: 0 };
  const f = standeeFrame(figure, ratio);

  // One finger moves its feet about the base; two size it. The handlers are made once, reading the latest.
  const [latest] = useState(() => {
    const live = {
      figure: {} as StandeeFigure,
      S: 1,
      squash: 1,
      h: 2,
      start: { x: 0, y: 0, h: 2 },
      from: { x: 0, y: 0 },
      /** The fingers' gap as a pinch began (0: not pinching). */
      pinch: 0,
    };
    return { set: (next: Partial<typeof live>) => Object.assign(live, next), get: () => live };
  });
  latest.set({ figure, S, h: f.h, squash: Math.max(0.1, look.base) });
  const [responder] = useState(() =>
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        const { figure: now, h } = latest.get();
        latest.set({ start: { x: now.x ?? 0, y: now.y ?? standeeFrame(now).feet.y, h }, from: { x: 0, y: 0 }, pinch: 0 });
      },
      onPanResponderMove: (e, g) => {
        const { start, from, pinch, S: size, figure: now, h } = latest.get();
        if (size <= 0) return;
        const touches = e.nativeEvent.touches;
        if (touches.length >= 2) {
          const d = Math.max(1, Math.hypot(touches[0].pageX - touches[1].pageX, touches[0].pageY - touches[1].pageY));
          if (!pinch) return void latest.set({ pinch: d, start: { ...start, h } });
          return setFigure({ ...now, h: clampH((start.h * d) / pinch) });
        }
        // A finger lifted from a pinch: the drag starts over from here, so the figure doesn't jump.
        if (pinch) {
          return void latest.set({ pinch: 0, from: { x: g.dx, y: g.dy }, start: { x: now.x ?? 0, y: now.y ?? standeeFrame(now).feet.y, h } });
        }
        // (Up and down the base as it's shown: squashed by the table's tilt.)
        setFigure({ ...now, x: clampFeet(start.x + (g.dx - from.x) / size), y: clampFeet(start.y + (g.dy - from.y) / (size * latest.get().squash)) });
      },
    }),
  );

  const base: TablePiece | null = edit
    ? { ...edit.base, image: undefined, standing: undefined, angle: 0, x: mid.x, y: mid.y, scale: S / PIECE_SIZE.token.w }
    : null;
  // As its table shows standees: its feet where its squashed base puts them, its figure squashed from there.
  const feetY = mid.y + f.feet.y * look.base * S;
  const box = { left: mid.x + f.left * S, top: feetY - f.h * look.figure * S, w: f.w * S, h: f.h * look.figure * S };
  const shadow = Math.min(f.w * 0.62, 0.8) * S;
  const touched = figure.h !== undefined || figure.x !== undefined || figure.y !== undefined;

  const done = () => {
    if (!uri) return;
    const kept: StandeeFigure = {};
    if (figure.h !== undefined) kept.h = round(figure.h);
    if (figure.x !== undefined) kept.x = round(figure.x);
    if (figure.y !== undefined) kept.y = round(figure.y);
    if (ratio) kept.ratio = round(ratio);
    onDone({ uri, original, figure: kept });
  };

  return (
    <Modal visible={edit !== null} animationType="slide" presentationStyle="fullScreen" supportedOrientations={ALL_ORIENTATIONS} onRequestClose={onCancel}>
      <View style={[styles.screen, { paddingTop: insets.top + 8 }]}>
        <Text style={styles.title}>Standee</Text>
        <Text style={styles.hint}>Drag to move it on its base. Pinch or slide to size it.</Text>

        <View style={styles.area} onLayout={(e: LayoutChangeEvent) => setArea({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}>
          {/* (Touches land on this, the whole space; nothing inside takes them.) */}
          <View style={StyleSheet.absoluteFill} {...responder.panHandlers}>
            {base && S > 0 ? (
              // (Its base in 3D, tilted as the table's standees are: its top squashed, its side showing below.)
              <View style={StyleSheet.absoluteFill} pointerEvents="none">
                {/* (Seen straight on, not as the table behind is turned.) */}
                <CameraTurnContext.Provider value={null}>
                  <StandeeLookContext.Provider value={look}>
                    <TablePieceView piece={base} standeeBase />
                  </StandeeLookContext.Provider>
                </CameraTurnContext.Provider>
              </View>
            ) : null}
            {picture && S > 0 ? (
              <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
                <Oval x={mid.x + f.feet.x * S - shadow / 2} y={feetY - shadow * 0.14 - S * 0.02} width={shadow} height={shadow * 0.28} color="rgba(0,0,0,0.35)">
                  <BlurMask blur={3} style="normal" />
                </Oval>
                <SkiaImage image={picture} x={box.left} y={box.top} width={box.w} height={box.h} fit="fill">
                  <Shadow dx={1.5} dy={2} blur={2.5} color="rgba(0,0,0,0.35)" />
                </SkiaImage>
              </Canvas>
            ) : null}
          </View>
          {busy || !uri ? (
            <View style={styles.busy} pointerEvents="none">
              <ActivityIndicator color={colors.accent} size="large" />
            </View>
          ) : null}
        </View>

        <Slider label="Size" value={Math.max(-1, Math.min(1, toSlider(f.h)))} onChange={(v) => setFigure((now) => ({ ...now, h: clampH(fromSlider(v)) }))} />

        {canCut || original ? (
          <Button
            label={original ? 'Uncut' : 'Cut out'}
            onPress={() => {
              if (!uri) return;
              if (original) {
                setUri(original);
                setOriginal(undefined);
                haptics.tick();
              } else void cut(uri);
            }}
            disabled={busy || !uri}
          />
        ) : null}

        <View style={[styles.actions, { paddingBottom: insets.bottom + 12 }]}>
          <Button label="Cancel" onPress={onCancel} style={{ flex: 1 }} />
          <Button
            label="Reset"
            onPress={() => {
              setFigure({});
              haptics.tick();
            }}
            disabled={busy || !touched}
            style={{ flex: 1 }}
          />
          <Button label="Done" variant="primary" onPress={done} disabled={busy || !uri} style={{ flex: 1.4 }} />
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg, paddingHorizontal: 16, gap: 10 },
  title: { color: colors.text, fontSize: 22, fontWeight: '700' },
  hint: { color: colors.textMuted, fontSize: 14 },
  area: { flex: 1, overflow: 'hidden', borderRadius: 12, backgroundColor: colors.surface },
  busy: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.25)' },
  actions: { flexDirection: 'row', gap: 10 },
});
