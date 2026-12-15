import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActionSheetIOS, Alert, Platform, Pressable, StyleSheet, View } from 'react-native';

import * as haptics from '../../lib/haptics';
import { faceArtColor, facePicture } from '../../lib/images';
import { usePro } from '../../lib/pro';
import { faceCount, PIECE_COLORS, withFace } from '../../lib/sandbox';
import type { TablePiece } from '../../lib/sandbox';
import { importImage } from '../../lib/storage';
import type { DiceTool, KitDie } from '../../lib/types';
import { colors } from '../../theme';
import { ActionSheet } from '../ActionSheet';
import { CropModal } from '../CropModal';
import { FaceSlots } from '../FaceSlots';
import { SpriteSheetModal } from '../SpriteSheetModal';
import { faceShape } from '../TablePieceView';

/** Where a die's face art is kept: with the tables' own pieces' pictures. */
const PICTURES = 'tokens';

export type DieMenuState = { id: string; view: 'color' | 'faces' } | null;

/** A kit's die as a table's piece, for what works on those. */
export const asPiece = (d: KitDie): TablePiece => ({ ...d, kind: 'die', x: 0, y: 0 });

/**
 * What holding a die opens: its color (all the picked dice's, if it's one of them), and, for a d6, faces of the
 * player's own (part of Pro), one at a time or cut from a sprite sheet.
 */
export function DieMenu({
  tool,
  change,
  menu,
  setMenu,
}: {
  tool: DiceTool;
  change: (next: DiceTool) => void;
  menu: DieMenuState;
  setMenu: (next: DieMenuState) => void;
}) {
  const pro = usePro();
  /** A picture chosen for a face, being cropped; or a sheet of faces, being cut up. */
  const [crop, setCrop] = useState<{ uri: string; id: string; face: number } | null>(null);
  const [sheet, setSheet] = useState<{ uri: string; id: string } | null>(null);
  // The page as it is now, for what comes back after a while (a picker, a crop).
  const latest = useRef(tool);
  useEffect(() => {
    latest.current = tool;
  }, [tool]);
  const picking = useRef(false);

  const die = menu ? tool.dice.find((d) => d.id === menu.id) : undefined;
  const targets = die?.selected ? tool.dice.filter((d) => d.selected) : die ? [die] : [];
  const later = (then: () => void) => setTimeout(then, 300);
  const failed = (e: unknown) => Alert.alert('Couldn’t use that picture', e instanceof Error ? e.message : String(e));

  const setColor = (color: string | undefined) => {
    const ids = new Set(targets.map((d) => d.id));
    haptics.tick();
    setMenu(null);
    change({ ...tool, dice: tool.dice.map((d) => (ids.has(d.id) ? { ...d, color } : d)) });
  };

  const setFaces = (id: string, make: (d: KitDie) => Pick<KitDie, 'faces' | 'faceColors'>) => {
    const now = latest.current;
    if (!now.dice.some((d) => d.id === id)) return;
    haptics.tick();
    change({ ...now, dice: now.dice.map((d) => (d.id === id ? { ...d, ...make(d) } : d)) });
    later(() => setMenu({ id, view: 'faces' }));
  };

  /** Asks where the picture's to come from, gets it, and hands it on. `face` none: a whole sheet of them. */
  const choose = (id: string, face: number | null) => {
    const from = async (source: 'photos' | 'files' | 'camera') => {
      // One picker at a time.
      if (picking.current) return;
      picking.current = true;
      try {
        let uri: string | undefined;
        if (source === 'files') {
          const doc = await DocumentPicker.getDocumentAsync({ type: 'image/*', copyToCacheDirectory: true });
          uri = doc.canceled ? undefined : doc.assets[0]?.uri;
        } else if (source === 'camera') {
          if (!(await ImagePicker.requestCameraPermissionsAsync()).granted) {
            return Alert.alert('Camera not allowed', 'Shufflevale can use the camera once it’s allowed in Settings → Shufflevale.');
          }
          const shot = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 1 });
          uri = shot.canceled ? undefined : shot.assets[0]?.uri;
        } else {
          const picked = await ImagePicker.launchImageLibraryAsync({
            mediaTypes: ['images'],
            preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Current,
          });
          uri = picked.canceled ? undefined : picked.assets[0]?.uri;
        }
        if (!uri) return;
        if (face === null) setSheet({ uri, id });
        else setCrop({ uri, id, face });
      } catch (e) {
        failed(e);
      } finally {
        picking.current = false;
      }
    };
    const own = face !== null && latest.current.dice.find((d) => d.id === id)?.faces?.[face];
    const standard = own ? () => setFaces(id, (d) => withFace(asPiece(d), face, null)) : null;
    const title = face === null ? 'Sprite sheet' : `Face ${face + 1}`;
    if (Platform.OS === 'ios') {
      const options = ['Photos', 'Files', 'Take a photo', ...(standard ? ['Use the standard face'] : []), 'Cancel'];
      ActionSheetIOS.showActionSheetWithOptions({ title, options, cancelButtonIndex: options.length - 1 }, (i) => {
        if (i < 3) void from((['photos', 'files', 'camera'] as const)[i]);
        else if (standard && i === 3) standard();
      });
      return;
    }
    Alert.alert(title, undefined, [
      { text: 'Photos', onPress: () => void from('photos') },
      { text: 'Files', onPress: () => void from('files') },
      { text: 'Take a photo', onPress: () => void from('camera') },
      ...(standard ? [{ text: 'Use the standard face', onPress: standard }] : []),
    ]);
  };

  const faces = menu?.view === 'faces' && die ? die : null;
  const shape = faceShape({ kind: 'die', sides: 6 });

  return (
    <>
      <ActionSheet
        visible={!!die}
        title={faces ? 'Die faces' : targets.length > 1 ? `Color ${targets.length} dice` : `d${die?.sides ?? 6} color`}
        place={Platform.OS === 'ios' && Platform.isPad ? { kind: 'center' } : undefined}
        closeLabel={faces ? 'Done' : undefined}
        banner={
          faces ? (
            <FaceSlots
              piece={asPiece(faces)}
              onPick={(face) => {
                setMenu(null);
                later(() => choose(faces.id, face));
              }}
            />
          ) : die ? (
            <View style={styles.swatches}>
              {Object.entries(PIECE_COLORS).map(([name, hex]) => (
                <Pressable
                  key={name}
                  onPress={() => setColor(hex)}
                  accessibilityRole="button"
                  accessibilityLabel={name}
                  accessibilityState={{ selected: die.color === hex }}
                  style={[styles.swatch, { backgroundColor: hex }, die.color === hex && styles.swatchOn]}
                />
              ))}
            </View>
          ) : null
        }
        actions={
          faces
            ? [
                { label: 'From a sprite sheet', onPress: () => later(() => choose(faces.id, null)) },
                ...(faces.faces
                  ? [{ label: 'Use the standard faces', onPress: () => change({ ...tool, dice: tool.dice.map((d) => (d.id === faces.id ? { ...d, faces: undefined, faceColors: undefined } : d)) }) }]
                  : []),
              ]
            : [
                ...(targets.some((d) => d.color) ? [{ label: targets.length > 1 ? 'Their own colors' : 'Its own color', onPress: () => setColor(undefined) }] : []),
                ...(die && faceCount(asPiece(die))
                  ? [
                      {
                        label: 'Custom faces',
                        pro: !pro,
                        keepsOpen: pro,
                        onPress: () => {
                          if (pro) return setMenu({ id: die.id, view: 'faces' });
                          later(() => router.push({ pathname: '/pro', params: { reason: 'components' } }));
                        },
                      },
                    ]
                  : []),
              ]
        }
        onClose={() => setMenu(null)}
      />
      <CropModal
        uris={crop ? [crop.uri] : []}
        ratio={shape.ratio}
        outline={shape.outline}
        title="Crop the face’s art"
        onDone={([cropped]) => {
          const was = crop;
          setCrop(null);
          if (!was || !cropped) return;
          (async () => {
            const picture = await facePicture(cropped, shape.ratio);
            const color = await faceArtColor(picture, shape.outline);
            const image = importImage(PICTURES, picture);
            setFaces(was.id, (d) => withFace(asPiece(d), was.face, image, color));
          })().catch(failed);
        }}
        onCancel={() => {
          const was = crop;
          setCrop(null);
          if (was) later(() => setMenu({ id: was.id, view: 'faces' }));
        }}
      />
      <SpriteSheetModal
        uri={sheet?.uri ?? null}
        cardRatio={shape.ratio}
        faces={6}
        onDone={(cut) => {
          const was = sheet;
          setSheet(null);
          if (!was || !cut.length) return;
          (async () => {
            const made: { image: string; color: string }[] = [];
            for (const uri of cut) {
              const picture = await facePicture(uri, shape.ratio);
              made.push({ image: importImage(PICTURES, picture), color: await faceArtColor(picture, shape.outline) });
            }
            setFaces(was.id, (d) => {
              let piece = asPiece(d);
              for (const [face, { image, color }] of made.entries()) piece = { ...piece, ...withFace(piece, face, image, color) };
              return { faces: piece.faces, faceColors: piece.faceColors };
            });
          })().catch(failed);
        }}
        onCancel={() => {
          const was = sheet;
          setSheet(null);
          if (was) later(() => setMenu({ id: was.id, view: 'faces' }));
        }}
      />
    </>
  );
}

const styles = StyleSheet.create({
  swatches: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 14, paddingVertical: 8, paddingHorizontal: 12 },
  swatch: { width: 40, height: 40, borderRadius: 20, borderWidth: 1, borderColor: 'rgba(255,255,255,0.25)' },
  swatchOn: { borderWidth: 3, borderColor: colors.accent },
});
