/**
 * A profile photo, checked and cleaned before it is stored (F01-T14).
 *
 * The browser sends a square JPEG it drew itself, but the server trusts no
 * client: the bytes must be one baseline or progressive JPEG of a sensible
 * size, and every APPn segment but the JFIF header, and every comment, is
 * dropped - EXIF (camera, time, GPS place), XMP, ICC and maker notes never
 * reach the disk. No library, no native code: the markers are walked here.
 */

export const PHOTO_MAX_BYTES = 600_000;
export const PHOTO_MIN_SIDE = 64;
export const PHOTO_MAX_SIDE = 1024;

export type CleanJpeg = { ok: true; bytes: Uint8Array; width: number; height: number } | { ok: false; error: string };

const BAD = { ok: false as const, error: "That is not a photo we can use. Choose a JPEG, PNG or WebP picture." };

/** Start-of-frame markers that carry the picture's size (not DHT C4, JPG C8 or DAC CC). */
function isFrame(m: number): boolean {
  return m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc;
}

export function cleanJpeg(input: Uint8Array): CleanJpeg {
  if (input.length > PHOTO_MAX_BYTES) return { ok: false, error: "That photo is too large. Try a smaller one." };
  if (input.length < 4 || input[0] !== 0xff || input[1] !== 0xd8) return BAD;
  const parts: Uint8Array[] = [input.subarray(0, 2)];
  let i = 2;
  let size: { width: number; height: number } | null = null;
  while (i < input.length) {
    if (input[i] !== 0xff) return BAD;
    // Fill bytes before a marker are allowed.
    while (i < input.length && input[i] === 0xff) i++;
    if (i >= input.length) return BAD;
    const marker = input[i];
    const start = i - 1;
    i++;
    if (marker === 0xd9) return BAD; // an end before any picture
    if ((marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      parts.push(input.subarray(start, i));
      continue;
    }
    if (i + 2 > input.length) return BAD;
    const length = (input[i] << 8) | input[i + 1];
    if (length < 2 || i + length > input.length) return BAD;
    const end = i + length;
    if (marker === 0xda) {
      // Start of scan: the picture data runs to the end marker. Anything after
      // the last end marker (some cameras append data there) is dropped too.
      let last = -1;
      for (let k = input.length - 2; k >= end; k--) {
        if (input[k] === 0xff && input[k + 1] === 0xd9) {
          last = k;
          break;
        }
      }
      if (last < 0 || !size) return BAD;
      parts.push(input.subarray(start, last + 2));
      break;
    }
    if (isFrame(marker)) {
      if (length < 8) return BAD;
      size = { height: (input[i + 3] << 8) | input[i + 4], width: (input[i + 5] << 8) | input[i + 6] };
    }
    const jfif =
      marker === 0xe0 && length >= 7 && input[i + 2] === 0x4a && input[i + 3] === 0x46 && input[i + 4] === 0x49 && input[i + 5] === 0x46 && input[i + 6] === 0;
    const dropped = (marker >= 0xe0 && marker <= 0xef && !jfif) || marker === 0xfe;
    if (!dropped) parts.push(input.subarray(start, end));
    i = end;
  }
  if (!size) return BAD;
  const { width, height } = size;
  if (Math.min(width, height) < PHOTO_MIN_SIDE) return { ok: false, error: "That photo is too small. Use a larger one." };
  if (Math.max(width, height) > PHOTO_MAX_SIDE) return BAD;
  const total = parts.reduce((n, p) => n + p.length, 0);
  const bytes = new Uint8Array(total);
  let at = 0;
  for (const p of parts) {
    bytes.set(p, at);
    at += p.length;
  }
  return { ok: true, bytes, width, height };
}
