// Whether a receipt photo's bytes are a whole JPEG or PNG picture, read the way a picture viewer walks the file: every part
// in order with its length, the PNG checksums, and the JPEG's compressed picture data up to its end marker. Used before a
// backup is written and before one is restored, so a damaged photo never replaces a good one (QA C2 and its re-read).
// Pure code, so it is tested on Windows.

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const LOOKUP = new Int16Array(128).fill(-1);
for (let i = 0; i < B64.length; i++) LOOKUP[B64.charCodeAt(i)] = i;

/** The bytes of well-formed base64 (length a multiple of 4, at most two "=" at the end), or null. */
export function base64Bytes(b64: string): Uint8Array | null {
  if (b64.length % 4 !== 0) return null;
  const pad = b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0;
  const out = new Uint8Array((b64.length / 4) * 3 - pad);
  let o = 0;
  for (let i = 0; i < b64.length; i += 4) {
    let v = 0;
    for (let j = 0; j < 4; j++) {
      const ch = b64.charCodeAt(i + j);
      const last = i + 4 === b64.length;
      const x = ch === 61 && last && j >= 4 - pad ? 0 : ch < 128 ? LOOKUP[ch] : -1; // 61 is "="
      if (x < 0) return null;
      v = (v << 6) | x;
    }
    if (o < out.length) out[o++] = (v >> 16) & 255;
    if (o < out.length) out[o++] = (v >> 8) & 255;
    if (o < out.length) out[o++] = v & 255;
  }
  return out;
}

let crcTable: Uint32Array | null = null;
function crc32(b: Uint8Array, from: number, to: number): number {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  let c = 0xffffffff;
  for (let i = from; i < to; i++) c = crcTable[(c ^ b[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

const u32 = (b: Uint8Array, i: number) => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** A whole PNG: the signature, IHDR first, at least one picture-data chunk, every checksum right, and IEND last. */
export function isWholePng(b: Uint8Array): boolean {
  if (b.length < 57 || !SIGNATURE.every((x, i) => b[i] === x)) return false;
  let p = 8;
  let first = true;
  let data = false;
  while (p + 12 <= b.length) {
    const len = u32(b, p);
    const type = String.fromCharCode(b[p + 4], b[p + 5], b[p + 6], b[p + 7]);
    const end = p + 12 + len;
    if (len > 0x7fffffff || end > b.length) return false;
    if (crc32(b, p + 4, p + 8 + len) !== u32(b, p + 8 + len)) return false;
    if (first && (type !== 'IHDR' || len !== 13)) return false;
    first = false;
    if (type === 'IDAT') data = true;
    if (type === 'IEND') return data && end === b.length;
    p = end;
  }
  return false;
}

/**
 * A whole JPEG: SOI, the marker segments in order (fill bytes allowed between them), a frame header, then compressed picture
 * data in which every FF byte is a stuffed zero, a restart marker or the next marker, up to the end marker FF D9. A few
 * filler bytes after the end are allowed.
 */
export function isWholeJpeg(b: Uint8Array): boolean {
  if (b.length < 100 || b[0] !== 0xff || b[1] !== 0xd8) return false;
  let p = 2;
  let frame = false;
  let scans = 0;
  while (p < b.length) {
    if (b[p] !== 0xff) return false;
    while (p < b.length && b[p] === 0xff) p++; // fill bytes before a marker
    if (p >= b.length) return false;
    const m = b[p++];
    if (m === 0xd9) return frame && scans > 0; // the end marker
    if (m < 0xc0 && m !== 0x01) return false; // not a marker at all: the file is damaged here
    if (m === 0xd8) return false;
    if (m === 0x01 || (m >= 0xd0 && m <= 0xd7)) continue; // markers with no length
    if (p + 2 > b.length) return false;
    const len = (b[p] << 8) | b[p + 1];
    if (len < 2 || p + len > b.length) return false;
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) frame = true;
    p += len;
    if (m !== 0xda) continue;
    if (!frame) return false;
    scans++;
    // The compressed picture data: runs until a byte pair FF xx that is a real marker.
    for (;;) {
      if (p >= b.length) return false; // cut short: no end marker
      if (b[p] !== 0xff) { p++; continue; }
      const n = b[p + 1];
      if (n === undefined) return false;
      if (n === 0x00 || (n >= 0xd0 && n <= 0xd7)) { p += 2; continue; }
      if (n === 0xff) { p++; continue; }
      break; // the next marker (another scan or table in a progressive JPEG, or the end)
    }
  }
  return false;
}

/** A photo's base64 really is a whole JPEG or PNG picture of the kind its name says. */
export function isPhotoData(name: string, data: unknown): boolean {
  if (typeof data !== 'string' || data.length < 8) return false;
  const b = base64Bytes(data);
  if (!b) return false;
  return name.endsWith('.png') ? isWholePng(b) : isWholeJpeg(b);
}
