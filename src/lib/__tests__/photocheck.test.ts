// QA re-read R1: the receipt-photo check walks the whole picture, so a damaged photo is caught and a valid one that uses
// optional JPEG fill bytes is not refused.
import { base64Bytes, isPhotoData, isWholeJpeg, isWholePng } from '../photocheck';
import { JPG, PNG } from './fixtures/photos';

const toB64 = (b: Uint8Array) => Buffer.from(b).toString('base64');
const bytes = (b64: string) => base64Bytes(b64)!;

describe('the receipt photo check', () => {
  it('the real JPEG and PNG fixtures pass, and base64 decodes the same as Node', () => {
    expect(isPhotoData('a.jpg', JPG)).toBe(true);
    expect(isPhotoData('a.png', PNG)).toBe(true);
    expect(Buffer.from(bytes(JPG)).equals(Buffer.from(JPG, 'base64'))).toBe(true);
  });
  it('a JPEG with an extra FF fill byte before a marker still passes', () => {
    const b = bytes(JPG);
    const filled = new Uint8Array(b.length + 1);
    filled.set(b.subarray(0, 2), 0);
    filled[2] = 0xff;
    filled.set(b.subarray(2), 3);
    expect(isWholeJpeg(filled)).toBe(true);
    expect(isPhotoData('a.jpg', toB64(filled))).toBe(true);
  });
  it('a PNG with one wrong checksum byte fails', () => {
    const b = bytes(PNG).slice();
    b[8 + 8 + 13] ^= 1; // the IHDR checksum
    expect(isWholePng(b)).toBe(false);
  });
  it('a PNG with a changed picture byte (checksum no longer matches) fails', () => {
    const b = bytes(PNG).slice();
    const idat = Buffer.from(b).indexOf('IDAT');
    b[idat + 6] ^= 0x40;
    expect(isWholePng(b)).toBe(false);
  });
  it('a JPEG whose compressed picture data holds a stray marker fails', () => {
    const b = bytes(JPG).slice();
    let sos = -1;
    for (let i = 2; i < b.length - 1; i++) if (b[i] === 0xff && b[i + 1] === 0xda) { sos = i; break; }
    expect(sos).toBeGreaterThan(0);
    const start = sos + 2 + ((b[sos + 2] << 8) | b[sos + 3]);
    b[start + 1] = 0xff;
    b[start + 2] = 0x12;
    expect(isWholeJpeg(b)).toBe(false);
  });
  it('cut-short files, the wrong kind for the name, and broken base64 fail', () => {
    const j = bytes(JPG);
    const p = bytes(PNG);
    expect(isWholeJpeg(j.subarray(0, j.length - 2))).toBe(false);
    expect(isWholeJpeg(j.subarray(0, Math.floor(j.length / 2)))).toBe(false);
    expect(isWholePng(p.subarray(0, p.length - 1))).toBe(false);
    expect(isPhotoData('a.png', JPG)).toBe(false);
    expect(isPhotoData('a.jpg', PNG)).toBe(false);
    expect(isPhotoData('a.jpg', JPG.slice(0, -1))).toBe(false);
    expect(isPhotoData('a.jpg', 'not base64!')).toBe(false);
    expect(isPhotoData('a.jpg', 42)).toBe(false);
  });
});
