import type { HomebaseDB } from '@/shared/db/database';
import { AppError } from '@/shared/errors/errors';
import type { FileSync } from '@/shared/files/fileSync';
import { cancelFileDelete, copyFile, holdFile, releaseFile, scheduleFileDelete, storeNewFile } from '@/shared/files/store';
import type { PreparedImage } from '@/shared/files/types';
import { photoHome, photoPaths, replacePhotos } from './photoText';
import { NOTE_BODY_MAX } from './limits';

/**
 * Fotos der Notizen im Gerät. Private Fotos liegen im Ordner der Person, gemeinsame in dem des Haushalts: Bei jedem
 * Speichern wandert deshalb eine Kopie dorthin, wo sie hingehört. Dateiname und Inhalt bleiben gleich.
 */
export type PhotoPlace = { householdId: string; userId: string; visibility: 'private' | 'household' };

/**
 * Neues Foto ablegen, sofort sichtbar und später hochgeladen. Bis die Notiz damit gespeichert ist, gilt es als
 * ungebraucht und verschwände nach der üblichen Wartezeit wieder.
 */
export async function storePhoto(db: HomebaseDB, place: PhotoPlace, image: PreparedImage, now = new Date()): Promise<string> {
  const path = photoHome(`${crypto.randomUUID()}.${image.ext}`, place);
  await db.transaction('rw', [db._files, db._file_deletes], async () => {
    await scheduleFileDelete(db, path, now.getTime());
    await storeNewFile(db, path, image, now);
  });
  return path;
}

/**
 * Text für diesen Ort: Fotos aus einem anderen Ordner werden kopiert. Liegt eines nicht auf dem Gerät, bleibt der
 * bisherige Verweis stehen. Läuft in der Transaktion, die auch die Notiz schreibt. `saved`: bisher gespeicherter Text;
 * nennt er die Kopie schon (der offene Entwurf aber noch den alten Ordner), wird nichts noch einmal hochgeladen.
 */
export async function housePhotos(db: HomebaseDB, place: PhotoPlace, body: string, now = new Date(), saved = ''): Promise<string> {
  let result = body;
  const housed = new Set(photoPaths(saved));
  for (const path of photoPaths(body)) {
    const home = photoHome(path, place);
    const next = replacePhotos(result, (p) => (p === path ? home : p));
    // Der eigene Ordner hat einen längeren Namen: lieber der alte Verweis als abgeschnittener Text
    const moves = home !== path && [...next].length <= NOTE_BODY_MAX && (housed.has(home) || (await copyFile(db, path, home, now)));
    // Gerade erst aufgeräumt, der offene Entwurf nennt es noch: aus dem anderen Ordner zurückholen
    if (home === path && !(await db._files.get(path))) {
      const other = photoHome(path, { ...place, visibility: place.visibility === 'private' ? 'household' : 'private' });
      if (await db._files.get(other)) await copyFile(db, other, path, now);
    }
    await keepPhoto(db, moves ? home : path);
    if (!moves) continue;
    result = next;
    // Nie in einer gemeinsamen Notiz gespeichert und noch nicht hochgeladen: gar nicht erst in den gemeinsamen Ordner laden
    if (place.visibility === 'private' && (await db._file_deletes.get(path))) await holdUnused(db, path);
  }
  return result;
}

/** Fotos, die in `before` standen und in `after` nicht mehr: nach der Wartezeit löschen, falls sie niemand mehr braucht */
export async function dropPhotos(db: HomebaseDB, before: string, after: string, now = new Date(), { holdUnsent = false } = {}): Promise<void> {
  const kept = new Set(photoPaths(after));
  for (const path of photoPaths(before)) {
    if (kept.has(path)) continue;
    // Noch nicht hochgeladen und jetzt privat: gar nicht erst in den gemeinsamen Ordner laden
    if (holdUnsent) await holdUnused(db, path);
    await scheduleFileDelete(db, path, now.getTime());
  }
}

/** Zurückhalten, außer eine andere Notiz zeigt das Foto noch */
async function holdUnused(db: HomebaseDB, path: string): Promise<void> {
  const used = await db.rows('notes').filter((note) => !note.deleted_at && String(note.body_md).includes(path)).count();
  if (!used) await holdFile(db, path);
}

async function keepPhoto(db: HomebaseDB, path: string): Promise<void> {
  await cancelFileDelete(db, path);
  await releaseFile(db, path);
}

export async function keepPhotos(db: HomebaseDB, body: string): Promise<void> {
  for (const path of photoPaths(body)) await keepPhoto(db, path);
}

/** Vor dem Umstellen privat/gemeinsam müssen alle Fotos auf dem Gerät sein, sonst sähen die anderen eine Lücke */
export async function loadPhotos(db: HomebaseDB, files: Pick<FileSync, 'ensureLocal'>, place: PhotoPlace, body: string): Promise<void> {
  const moving = photoPaths(body).filter((path) => photoHome(path, place) !== path);
  await Promise.all(moving.map((path) => files.ensureLocal(path, { retry: true })));
  for (const path of moving) if (!(await db._files.get(path))) throw new AppError('notes.photo.notHere');
}
