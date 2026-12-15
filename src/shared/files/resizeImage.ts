import { AppError } from '@/shared/errors/errors';
import type { PreparedImage } from './types';

/** Längste Seite eines gespeicherten Bildes (Entscheidung 2026-12-15: 800 px reicht fürs Vergrößern am Handy) */
export const IMAGE_MAX_SIDE = 800;
/** Grenze des Buckets (Migration 0007) */
export const IMAGE_MAX_BYTES = 2 * 1024 * 1024;

/** Neue Größe: längste Seite höchstens maxSide, Seitenverhältnis bleibt, nie vergrößern */
export function fitSize(width: number, height: number, maxSide = IMAGE_MAX_SIDE): { width: number; height: number } {
  const scale = Math.min(1, maxSide / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

async function decode(file: Blob): Promise<{ source: CanvasImageSource; width: number; height: number; close?: () => void }> {
  try {
    // dreht Handyfotos anhand der EXIF-Angabe richtig herum
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
    return { source: bitmap, width: bitmap.width, height: bitmap.height, close: () => bitmap.close() };
  } catch {
    // ältere Browser: über ein <img> laden
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      return { source: img, width: img.naturalWidth, height: img.naturalHeight };
    } catch (error) {
      throw new AppError('files.unsupported', { cause: error });
    } finally {
      URL.revokeObjectURL(url);
    }
  }
}

function toBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

/**
 * Bild im Browser verkleinern (höchstens 800 px) und als WebP speichern. Safari kann kein WebP erzeugen:
 * dann JPEG (mit weißem Hintergrund, JPEG kennt keine Transparenz).
 */
export async function prepareImage(file: Blob, maxSide = IMAGE_MAX_SIDE): Promise<PreparedImage> {
  if (file.type && !file.type.startsWith('image/')) throw new AppError('files.unsupported');
  const decoded = await decode(file);
  try {
    const size = fitSize(decoded.width, decoded.height, maxSide);
    const canvas = document.createElement('canvas');
    canvas.width = size.width;
    canvas.height = size.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new AppError('files.unsupported');
    ctx.drawImage(decoded.source, 0, 0, size.width, size.height);

    let blob = await toBlob(canvas, 'image/webp', 0.8);
    let ext: PreparedImage['ext'] = 'webp';
    if (!blob || blob.type !== 'image/webp') {
      ctx.globalCompositeOperation = 'destination-over';
      ctx.fillStyle = '#ffffff'; // nur Hintergrund im Bild, keine Oberflächenfarbe
      ctx.fillRect(0, 0, size.width, size.height);
      blob = await toBlob(canvas, 'image/jpeg', 0.85);
      ext = 'jpg';
    }
    if (!blob) throw new AppError('files.unsupported');
    if (blob.size > IMAGE_MAX_BYTES) throw new AppError('files.tooLarge');
    return { data: await blob.arrayBuffer(), type: ext === 'webp' ? 'image/webp' : 'image/jpeg', ext };
  } finally {
    decoded.close?.();
  }
}
