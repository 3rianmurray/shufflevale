// Straightening custom art by eye: the picture's own corners are dragged about over a grid till it lines up, and what
// a frame round it takes in is saved. (The other way round from a card's corner pin, where the corners are put on the
// card in the photo: see cardWarp.ts.)
import { FilterMode, ImageFormat, MipmapMode, Skia } from '@shopify/react-native-skia';
import { File, Paths } from 'expo-file-system';

import { homography, insideQuad } from './cardScan';
import type { Quad } from './cardScan';
import { newId } from './id';
import { hasTransparency } from './images';

/** What's kept: a rectangle in the picture's own pixels (as it lay before its corners were moved). */
export interface Frame {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The longest side saved (custom art is kept no bigger). */
const MOST = 2048;

export const cornersOf = ({ x, y, w, h }: Frame): Quad => [
  { x, y },
  { x: x + w, y },
  { x: x + w, y: y + h },
  { x, y: y + h },
];

/** Stretches the picture so its corners lie at `corners`, and saves what's in `frame`. Returns the new file's uri. */
export async function warpArt(uri: string, size: { width: number; height: number }, corners: Quad, frame: Frame): Promise<string> {
  const image = Skia.Image.MakeImageFromEncoded(await Skia.Data.fromURI(uri));
  if (!image) throw new Error('Could not read the picture');
  const k = Math.min(1, MOST / Math.max(frame.w, frame.h));
  const surface = Skia.Surface.Make(Math.max(1, Math.round(frame.w * k)), Math.max(1, Math.round(frame.h * k)));
  if (!surface) throw new Error('Could not make the picture');
  const canvas = surface.getCanvas();
  canvas.clear(Skia.Color('transparent'));
  canvas.scale(k, k);
  canvas.translate(-frame.x, -frame.y);
  canvas.concat(Skia.Matrix(homography(cornersOf({ x: 0, y: 0, w: size.width, h: size.height }), corners)));
  const whole = Skia.XYWHRect(0, 0, image.width(), image.height());
  canvas.drawImageRectOptions(image, whole, Skia.XYWHRect(0, 0, size.width, size.height), FilterMode.Linear, MipmapMode.Linear);
  surface.flush();
  // See-through where the picture doesn't reach (or already was): a PNG, keeping that; otherwise a JPEG.
  const png = !cornersOf(frame).every((p) => insideQuad(corners, p)) || (await hasTransparency(uri));
  const out = new File(Paths.cache, `art-${newId()}.${png ? 'png' : 'jpg'}`);
  out.create();
  out.write(surface.makeImageSnapshot().encodeToBase64(png ? ImageFormat.PNG : ImageFormat.JPEG, 92), { encoding: 'base64' });
  return out.uri;
}
