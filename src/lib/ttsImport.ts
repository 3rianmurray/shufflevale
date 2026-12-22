// Opening a Tabletop Simulator table (a mod's or a save's .json): its pictures downloaded, its card sheets cut into
// cards, and the whole read back as a Shufflevale file is (see tts.ts for the working out, and app/open.tsx, which
// shows it before it's added). The pictures are kept in a folder of their own in the cache till it's `done`.
import { Directory, File, FileMode, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import type { ImageRef } from 'expo-image-manipulator';

import { DeckFileError, PICTURE_HEAD, pixelsOf, unpackBuilt } from './deckFile';
import type { FilePicture } from './deckFile';
import type { OpenedFile } from './deckExport';
import { newId } from './id';
import { hasTransparency } from './images';
import { pngDrawnBox } from './pngAlpha';
import { cellRect, isTtsSave, MAX_TTS_PICTURES, pictureKey, standeeOf, ttsFile, ttsNotes, ttsPictures } from './tts';
import type { TtsPicture, TtsPixels } from './tts';

/** How far along opening one is, to show: what's being done, and how many of how many. */
export interface TtsProgress {
  step: 'Downloading pictures' | 'Cutting cards';
  done: number;
  of: number;
}

/** A card's longest side once cut, at most, and other pictures'. */
const CARD_SIDE = 1100;
const PICTURE_SIDE = 2048;
/** The most pixels a sheet is opened at (made smaller as it's read, if it's bigger): 160 MB of memory. */
const SHEET_PIXELS = 40_000_000;
/** The biggest 3D model read for whether it's a cardboard figure, a figure's tallest once cut, and how wide a copy is looked at to trim it. */
const MAX_MESH_BYTES = 2_000_000;
const FIGURE_SIDE = 900;
const TRIM_LOOK = 240;
/** How many pictures are downloaded at once. */
const AT_ONCE = 4;

/** A downloaded picture: where it is, its type and its size in pixels. */
interface Got {
  file: File;
  ext: 'jpg' | 'png';
  w: number;
  h: number;
}

/** A picture's type and size, from its first bytes (null if it isn't a picture the app can show). */
function lookAt(file: File): { ext: 'jpg' | 'png'; w: number; h: number } | null {
  const handle = file.open(FileMode.ReadOnly);
  try {
    const head = handle.readBytesSync(Math.min(PICTURE_HEAD, handle.size ?? PICTURE_HEAD));
    const px = pixelsOf(head);
    if (!px) return null;
    return { ext: head[0] === 0x89 ? 'png' : 'jpg', ...px };
  } finally {
    handle.close();
  }
}

/** A saved picture, read when it's added. */
const pictureAt = (uri: string, ext: string): FilePicture => ({ ext, name: uri, bytes: () => new File(uri).bytesSync() });

/**
 * Reads a TTS table from its text: downloads its pictures (saying how far along, and stopping if `stopped` says so),
 * cuts its cards from their sheets, and gives it as a Shufflevale file, with notes for what came differently (3D
 * figures as playing pieces) or not at all. Throws a DeckFileError, with a message for the player, if it can't.
 */
export async function readTtsFile(text: string, progress?: (p: TtsProgress) => void, stopped?: () => boolean): Promise<OpenedFile> {
  let save: unknown;
  try {
    save = JSON.parse(text);
  } catch {
    throw new DeckFileError('This Tabletop Simulator file is damaged.');
  }
  if (!isTtsSave(save)) throw new DeckFileError("This file isn't a Shufflevale deck.");
  const wanted = ttsPictures(save);
  const urls = [...new Set(wanted.map((p) => p.url))];
  if (urls.length > MAX_TTS_PICTURES) throw new DeckFileError(`This table has ${urls.length} pictures, more than can be opened (${MAX_TTS_PICTURES}).`);
  const folder = new Directory(Paths.cache, `tts-${newId()}`);
  folder.create({ intermediates: true });
  const done = () => {
    try {
      if (folder.exists) folder.delete();
    } catch {
      // Only taking a little room till the cache is cleared.
    }
  };
  /**
   * A picture made, saved with the rest of the table's: as a PNG if it has see-through parts (a die-cut card, a
   * token cut to its shape), so it's drawn with nothing behind it; otherwise as a JPEG, as the app keeps pictures.
   */
  const keep = async (ref: ImageRef, png: boolean, prefix: string): Promise<FilePicture> => {
    if (png) {
      const out = await ref.saveAsync({ format: SaveFormat.PNG });
      const kept = new File(folder, `${prefix}${newId()}.png`);
      new File(out.uri).move(kept);
      if (await hasTransparency(kept.uri)) return pictureAt(kept.uri, 'png');
      kept.delete();
    }
    const out = await ref.saveAsync({ format: SaveFormat.JPEG, compress: 0.88 });
    const kept = new File(folder, `${prefix}${newId()}.jpg`);
    new File(out.uri).move(kept);
    return pictureAt(kept.uri, 'jpg');
  };
  try {
    // Each link's picture, downloaded once (a few at a time); one that can't be had is left out.
    const got = new Map<string, Got>();
    let finished = 0;
    progress?.({ step: 'Downloading pictures', done: 0, of: urls.length });
    const queue = [...urls];
    const worker = async () => {
      for (let url = queue.shift(); url !== undefined; url = queue.shift()) {
        if (stopped?.()) return;
        try {
          const file = await File.downloadFileAsync(url, new File(folder, `p${newId()}`));
          const seen = lookAt(file);
          if (!seen) {
            file.delete();
          } else {
            // Named for its type, as pictures are.
            const named = new File(folder, `p${newId()}.${seen.ext}`);
            file.move(named);
            got.set(url, { file: named, ...seen });
          }
        } catch {
          // Gone, or not a picture: left out (and said, as what's missing).
        }
        progress?.({ step: 'Downloading pictures', done: ++finished, of: urls.length });
      }
    };
    await Promise.all(Array.from({ length: AT_ONCE }, worker));
    if (stopped?.()) throw new DeckFileError('Stopped.');
    if (!got.size) throw new DeckFileError('None of this table’s pictures could be downloaded. Check the connection and try again.');

    // Cards cut from their sheets (each sheet opened once, no bigger than its cards need), the rest as they are (or
    // made smaller).
    const pictures = new Map<string, FilePicture>();
    const cells = wanted.filter((p): p is Extract<TtsPicture, { cell: number }> => 'cell' in p && got.has(p.url));
    const sheets = [...new Set(cells.map((c) => c.url))];
    let cut = 0;
    for (const url of sheets) {
      if (stopped?.()) throw new DeckFileError('Stopped.');
      const sheet = got.get(url)!;
      const mine = cells.filter((c) => c.url === url);
      const { rows, columns } = mine[0];
      const cellLong = Math.max(sheet.w / columns, sheet.h / rows);
      const shrink = Math.min(1, CARD_SIDE / cellLong, Math.sqrt(SHEET_PIXELS / (sheet.w * sheet.h)));
      const opened = await ImageManipulator.manipulate(sheet.file.uri, shrink < 1 ? { maxWidth: Math.round(sheet.w * shrink) } : undefined).renderAsync();
      try {
        for (const c of mine) {
          const rect = cellRect(c, opened.width, opened.height);
          const ref = await ImageManipulator.manipulate(opened).crop(rect).renderAsync();
          try {
            pictures.set(pictureKey(c), await keep(ref, sheet.ext === 'png', 'c'));
          } finally {
            ref.release();
          }
          progress?.({ step: 'Cutting cards', done: ++cut, of: cells.length });
        }
      } finally {
        opened.release();
      }
    }
    // Cardboard figures: each model's shape downloaded and read (see standeeOf), and its figure cut from its picture,
    // trimmed to what's drawn. One that isn't a standee stays a playing piece.
    const figureSizes = new Map<string, { w: number; h: number; base: number }>();
    const models = wanted.filter((p): p is Extract<TtsPicture, { mesh: string }> => 'mesh' in p && got.has(p.url));
    for (const p of models) {
      if (stopped?.()) throw new DeckFileError('Stopped.');
      try {
        const mesh = await File.downloadFileAsync(p.mesh, new File(folder, `m${newId()}.obj`));
        const shape = (mesh.size ?? 0) <= MAX_MESH_BYTES ? standeeOf(await mesh.text()) : null;
        mesh.delete();
        if (!shape) continue;
        const pic = got.get(p.url)!;
        const rect = { originX: Math.round(shape.x0 * pic.w), originY: Math.round(shape.y0 * pic.h), width: Math.round((shape.x1 - shape.x0) * pic.w), height: Math.round((shape.y1 - shape.y0) * pic.h) };
        if (rect.width < 8 || rect.height < 8) continue;
        const ref = await ImageManipulator.manipulate(pic.file.uri).crop(rect).renderAsync();
        let figure = ref;
        try {
          // Trimmed to what's drawn, from a small copy's see-through parts.
          if (pic.ext === 'png') {
            const look = await (await ImageManipulator.manipulate(ref).resize({ width: Math.min(TRIM_LOOK, ref.width) }).renderAsync()).saveAsync({ format: SaveFormat.PNG });
            const box = pngDrawnBox(new File(look.uri).bytesSync());
            new File(look.uri).delete();
            if (box) {
              const pad = 0.01;
              const x0 = Math.max(0, box.x0 - pad);
              const y0 = Math.max(0, box.y0 - pad);
              const trim = { originX: Math.round(x0 * ref.width), originY: Math.round(y0 * ref.height), width: Math.round((Math.min(1, box.x1 + pad) - x0) * ref.width), height: Math.round((Math.min(1, box.y1 + pad) - y0) * ref.height) };
              const trimmed = ImageManipulator.manipulate(ref).crop(trim);
              figure = await (trim.height > FIGURE_SIDE ? trimmed.resize({ height: FIGURE_SIDE }) : trimmed).renderAsync();
            }
          }
          const kept = await keep(figure, pic.ext === 'png', 'f');
          pictures.set(pictureKey(p), kept);
          figureSizes.set(pictureKey(p), { w: figure.width, h: figure.height, base: shape.base });
        } finally {
          if (figure !== ref) figure.release();
          ref.release();
        }
      } catch {
        // Its shape couldn't be had or read: a playing piece stands in for it.
      }
    }
    for (const p of wanted) {
      if ('cell' in p || 'mesh' in p) continue;
      const pic = got.get(p.url);
      if (!pic) continue;
      const small = Math.max(pic.w, pic.h) <= PICTURE_SIDE;
      // A JPEG small enough is kept as it came; a PNG is looked at for see-through parts (see `keep`).
      if (small && pic.ext === 'jpg') {
        pictures.set(pictureKey(p), pictureAt(pic.file.uri, 'jpg'));
        continue;
      }
      const big = pic.w >= pic.h;
      const ref = await ImageManipulator.manipulate(pic.file.uri, small ? undefined : big ? { maxWidth: PICTURE_SIDE } : { maxHeight: PICTURE_SIDE }).renderAsync();
      try {
        pictures.set(pictureKey(p), await keep(ref, pic.ext === 'png', 'w'));
      } finally {
        ref.release();
      }
    }

    // The table worked out with the sizes of what came, then read back as any file is.
    const sizeOf = new Map<string, TtsPixels>(
      wanted.flatMap((p) => {
        const pic = got.get(p.url);
        if ('mesh' in p) return figureSizes.has(pictureKey(p)) ? [[pictureKey(p), figureSizes.get(pictureKey(p))!] as const] : [];
        return pic && pictures.has(pictureKey(p)) ? [[pictureKey(p), { w: pic.w, h: pic.h }] as const] : [];
      }),
    );
    const built = ttsFile(save, (key) => sizeOf.get(key));
    const missing = urls.length - got.size;
    const notes = [...ttsNotes(built.summary), ...(missing ? [`${missing} ${missing === 1 ? 'picture' : 'pictures'} couldn’t be downloaded.`] : [])];
    const found = unpackBuilt(built.file, (key) => {
      const p = pictures.get(key);
      if (!p) throw new DeckFileError('Some of this table’s pictures are missing.');
      return p;
    });
    return { ...found, notes, done };
  } catch (e) {
    done();
    throw e;
  }
}
