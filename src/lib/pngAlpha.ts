// Whether a PNG has see-through pixels, and where its solid part is: decoded here in plain JavaScript (pure logic,
// so it can be tested), for keeping card art with transparency (e.g. die-cut shapes, rounded corners) as PNG rather
// than flattening it, and for trimming a cut-out to what's in it.
import { unzlibSync } from 'fflate';

/** Pixels at least this opaque count as solid (a PNG exported "with alpha" is often all but solid). */
const SOLID = 250;
/** Pixels at least this opaque count as part of what's drawn (a cut-out's soft edge included). */
const DRAWN = 24;

const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];

/** A PNG's header: its size and how its pixels are kept, and its compressed pixels. */
function readPng(bytes: Uint8Array) {
  if (bytes.length < 33 || SIGNATURE.some((b, i) => bytes[i] !== b)) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let width = 0;
  let height = 0;
  let depth = 0;
  let colorType = 0;
  let interlaced = false;
  let hasTrns = false;
  const idat: Uint8Array[] = [];
  for (let at = 8; at + 8 <= bytes.length; ) {
    const length = view.getUint32(at);
    const type = String.fromCharCode(bytes[at + 4], bytes[at + 5], bytes[at + 6], bytes[at + 7]);
    const data = bytes.subarray(at + 8, at + 8 + length);
    if (type === 'IHDR') {
      width = view.getUint32(at + 8);
      height = view.getUint32(at + 12);
      depth = data[8];
      colorType = data[9];
      interlaced = data[12] === 1;
    } else if (type === 'tRNS') hasTrns = true;
    else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    at += 12 + length;
  }
  return { width, height, depth, colorType, interlaced, hasTrns, idat };
}

/**
 * Each row's alpha, top to bottom (8-bit, non-interlaced gray+alpha or RGBA only): `row(y, alphaAt)`, stopping
 * when it returns true.
 */
function eachAlphaRow(png: NonNullable<ReturnType<typeof readPng>>, row: (y: number, alphaAt: (x: number) => number) => boolean | void) {
  const { width, height, colorType, idat } = png;
  const joined = new Uint8Array(idat.reduce((n, d) => n + d.length, 0));
  idat.reduce((at, d) => (joined.set(d, at), at + d.length), 0);
  const raw = unzlibSync(joined);
  const bpp = colorType === 6 ? 4 : 2;
  const stride = width * bpp;
  let prev = new Uint8Array(stride);
  let cur = new Uint8Array(stride);
  for (let y = 0; y < height; y++) {
    const start = y * (stride + 1);
    const filter = raw[start];
    for (let x = 0; x < stride; x++) {
      const v = raw[start + 1 + x];
      const a = x >= bpp ? cur[x - bpp] : 0;
      const b = prev[x];
      const c = x >= bpp ? prev[x - bpp] : 0;
      let p = v;
      if (filter === 1) p = v + a;
      else if (filter === 2) p = v + b;
      else if (filter === 3) p = v + ((a + b) >> 1);
      else if (filter === 4) {
        const pa = Math.abs(b - c);
        const pb = Math.abs(a - c);
        const pc = Math.abs(a + b - 2 * c);
        p = v + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c);
      }
      cur[x] = p & 255;
    }
    const line = cur;
    if (row(y, (x) => line[x * bpp + bpp - 1])) return;
    [prev, cur] = [cur, prev];
  }
}

const hasAlphaChannel = (png: NonNullable<ReturnType<typeof readPng>>) => png.colorType === 4 || png.colorType === 6;
const readable = (png: NonNullable<ReturnType<typeof readPng>>) => png.depth === 8 && !png.interlaced && png.width > 0 && png.height > 0;

/**
 * Whether a PNG file has any see-through pixels. Reads 8-bit, non-interlaced gray+alpha and RGBA images in full
 * (what the image tools write); for the rest, goes by the header: a transparency chunk means see-through.
 */
export function pngHasTransparency(bytes: Uint8Array): boolean {
  const png = readPng(bytes);
  if (!png) return false;
  // No alpha channel: see-through only by a transparency chunk (a palette entry or a color key).
  if (!hasAlphaChannel(png)) return png.hasTrns;
  // An alpha channel this reader doesn't unpack: assume it's used.
  if (!readable(png)) return true;
  let found = false;
  eachAlphaRow(png, (_, alphaAt) => {
    for (let x = 0; x < png.width; x++) if (alphaAt(x) < SOLID) return (found = true);
  });
  return found;
}

/**
 * Where a PNG's drawn part is (the box round every pixel that isn't all but clear), as shares of its width and
 * height; or nothing, if it can't be told (no alpha this reads) or nothing's drawn.
 */
export function pngDrawnBox(bytes: Uint8Array): { x0: number; y0: number; x1: number; y1: number } | null {
  const png = readPng(bytes);
  if (!png || !hasAlphaChannel(png) || !readable(png)) return null;
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -1;
  let y1 = -1;
  eachAlphaRow(png, (y, alphaAt) => {
    for (let x = 0; x < png.width; x++) {
      if (alphaAt(x) < DRAWN) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      y1 = y;
    }
  });
  if (x1 < 0) return null;
  return { x0: x0 / png.width, y0: y0 / png.height, x1: (x1 + 1) / png.width, y1: (y1 + 1) / png.height };
}
