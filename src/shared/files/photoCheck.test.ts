import { expect, it } from 'vitest';
import { AUDIO_MAX_BYTES, checkFile, checkPhoto } from './photoCheck';

const bytes = (...parts: (string | number[])[]) => new Uint8Array(parts.flatMap((p) => (typeof p === 'string' ? [...p].map((c) => c.charCodeAt(0)) : p)));
/** kleinstes Byte zuerst / größtes zuerst */
const le = (v: number) => [v & 255, v >> 8];
const be = (v: number) => [v >> 8, v & 255];

const webp = (w: number, h: number) => bytes('RIFF', [0, 0, 0, 0], 'WEBPVP8 ', [0, 0, 0, 0], [0, 0, 0, 0x9d, 1, 0x2a], le(w), le(h));
const webpX = (w: number, h: number) => bytes('RIFF', [0, 0, 0, 0], 'WEBPVP8X', [10, 0, 0, 0], [0, 0, 0, 0], le(w - 1), [0], le(h - 1), [0]);
const webpL = (w: number, h: number) => {
  const bits = (w - 1) | ((h - 1) << 14);
  return bytes('RIFF', [0, 0, 0, 0], 'WEBPVP8L', [0, 0, 0, 0], [0x2f], [bits & 255, (bits >> 8) & 255, (bits >> 16) & 255, bits >>> 24]);
};
const jpeg = (w: number, h: number) => bytes([0xff, 0xd8], [0xff, 0xe0, 0, 6, 1, 2, 3, 4], [0xff, 0xc0, 0, 11, 8], be(h), be(w));
const png = (w: number, h: number) => bytes([0x89], 'PNG\r\n', [0x1a, 0x0a], [0, 0, 0, 13], 'IHDR', [0, 0], be(w), [0, 0], be(h));

it('erkennt Art und Größe am Inhalt', () => {
  expect(checkPhoto(webp(1600, 900))).toMatchObject({ type: 'image/webp', ext: 'webp' });
  expect(checkPhoto(webpX(1600, 1600))?.ext).toBe('webp');
  expect(checkPhoto(webpL(800, 600))?.ext).toBe('webp');
  expect(checkPhoto(jpeg(800, 600))).toMatchObject({ type: 'image/jpeg', ext: 'jpg' });
  expect(checkPhoto(png(10, 10))).toMatchObject({ type: 'image/png', ext: 'png' });
});

it('lehnt zu Großes, Fremdes und Abgeschnittenes ab', () => {
  for (const make of [webp, webpX, webpL, jpeg, png]) {
    expect(checkPhoto(make(1601, 10))).toBeNull();
    expect(checkPhoto(make(10, 1601))).toBeNull();
    expect(checkPhoto(make(800, 600).slice(0, 18))).toBeNull();
  }
  expect(checkPhoto(bytes('<svg onload="alert(1)">            '))).toBeNull();
  expect(checkPhoto(new Uint8Array())).toBeNull();
  const heavy = new Uint8Array(2 * 1024 * 1024 + 1);
  heavy.set(webp(10, 10));
  expect(checkPhoto(heavy)).toBeNull();
});

it('Aufnahmen: Inhalt und Endung müssen zusammenpassen', () => {
  const mp4 = bytes([0, 0, 0, 24], 'ftypmp42', [0, 0]);
  const webm = bytes([0x1a, 0x45, 0xdf, 0xa3], [0, 0, 0, 0, 0, 0, 0, 0]);
  expect(checkFile('a.m4a', mp4)).toMatchObject({ type: 'audio/mp4', ext: 'm4a' });
  expect(checkFile('a.webm', webm)).toMatchObject({ type: 'audio/webm', ext: 'webm' });
  expect(checkFile('a.webp', mp4)).toBeNull();
  expect(checkFile('a.m4a', png(10, 10))).toBeNull();
  expect(checkFile('a.m4a', bytes('<html><script>'))).toBeNull();
  expect(checkFile('a.webp', webp(10, 10))).toMatchObject({ ext: 'webp' });
  const big = new Uint8Array(AUDIO_MAX_BYTES + 1);
  big.set(webm);
  expect(checkFile('a.webm', big)).toBeNull();
});
