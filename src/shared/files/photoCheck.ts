import { IMAGE_MAX_BYTES } from './resizeImage';
import type { PreparedImage } from './types';

/** So groß ist kein Foto der App (Notizen: 1600, alles andere 800) */
const MAX_SIDE = 1600;

const text = (data: Uint8Array, from: number, length: number) => String.fromCharCode(...data.subarray(from, from + length));

type Found = { type: string; ext: PreparedImage['ext']; width: number; height: number };

function identify(data: Uint8Array): Found | null {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  if (text(data, 0, 4) === 'RIFF' && text(data, 8, 4) === 'WEBP') {
    const found = (width: number, height: number): Found => ({ type: 'image/webp', ext: 'webp', width, height });
    const kind = text(data, 12, 4);
    if (kind === 'VP8 ') return found(view.getUint16(26, true) & 0x3fff, view.getUint16(28, true) & 0x3fff);
    if (kind === 'VP8L') {
      const bits = view.getUint32(21, true);
      return found((bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1);
    }
    // Größen stehen als 24-Bit-Zahlen minus 1
    if (kind === 'VP8X') return found((view.getUint32(24, true) & 0xffffff) + 1, (view.getUint32(26, true) >>> 8) + 1);
    return null;
  }
  if (view.getUint32(0) === 0x89504e47 && text(data, 12, 4) === 'IHDR') {
    return { type: 'image/png', ext: 'png', width: view.getUint32(16), height: view.getUint32(20) };
  }
  if (view.getUint16(0) === 0xffd8) {
    // Von Abschnitt zu Abschnitt bis zu dem mit der Bildgröße (SOF)
    for (let at = 2; ; at += 2 + view.getUint16(at + 2)) {
      if (view.getUint8(at) !== 0xff) return null;
      const marker = view.getUint8(at + 1);
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
        return { type: 'image/jpeg', ext: 'jpg', width: view.getUint16(at + 7), height: view.getUint16(at + 5) };
      }
    }
  }
  return null;
}

/** Foto aus einer fremden Datei: Art und Größe stehen im Inhalt, dem Namen glaubt die App nicht. null = kein brauchbares Foto */
export function checkPhoto(data: Uint8Array<ArrayBuffer>): PreparedImage | null {
  if (data.length > IMAGE_MAX_BYTES) return null;
  let found: Found | null;
  try {
    found = identify(data);
  } catch {
    // abgeschnitten: hinter dem Ende gelesen
    return null;
  }
  if (!found || !found.width || !found.height || Math.max(found.width, found.height) > MAX_SIDE) return null;
  return { data: data.slice().buffer, type: found.type, ext: found.ext };
}
