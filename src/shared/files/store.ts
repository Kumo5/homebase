import type { HomebaseDB } from '@/shared/db/database';
import { notifyLocalChange, updateRow } from '@/shared/db/repository';
import { AppError } from '@/shared/errors/errors';
import type { SyncRow } from '@/shared/sync/types';
import type { ImageDraft, PreparedFile, PreparedImage } from './types';

/**
 * Lokale Seite der Dateien: neue Bilder ablegen, Löschungen vormerken, Bild an einer Zeile setzen.
 * Der Abgleich mit dem Server passiert in fileSync.ts.
 */

/** Ordner der Bilder je Bereich. Die Datenbank erlaubt „einkauf“ (0007), „vorrat“ (0010) und „rezepte“ (0023). Notizfotos (0019) haben eigene Pfade im Modul. */
export type FileFolder = 'einkauf' | 'vorrat' | 'rezepte';

/**
 * Wartezeit, bevor eine nicht mehr gebrauchte Datei auf dem Server gelöscht wird: 7 Tage.
 * - viel länger als jede „Rückgängig“-Meldung (auch wenn sie im Hintergrund angehalten wird)
 * - ein Gerät, das offline noch die alte Fassung der Zeile hat, kann in der Zeit synchronisieren;
 *   kommt das alte Bild dadurch zurück, sieht der Server-Check vor dem Löschen das (fileSync.ts)
 */
export const FILE_DELETE_DELAY_MS = 7 * 24 * 60 * 60 * 1000;

/** Pfad wie in Migration 0007 verlangt: <household_id>/<ordner>/<zufällige uuid>.<endung> */
export function newFilePath(householdId: string, folder: FileFolder, ext: PreparedImage['ext']): string {
  return `${householdId}/${folder}/${crypto.randomUUID()}.${ext}`;
}

/** Neue Datei lokal ablegen und zum Hochladen vormerken */
export async function storeNewFile(db: HomebaseDB, path: string, image: PreparedFile, now = new Date()): Promise<void> {
  await putNewFile(db, path, image, now);
  notifyLocalChange();
}

/** Wie storeNewFile, für Aufrufer mit eigener Transaktion */
export function putNewFile(db: HomebaseDB, path: string, image: Pick<PreparedFile, 'data' | 'type'>, now: Date) {
  return db._files.put({
    path,
    data: image.data,
    type: image.type,
    upload: 1,
    attempts: 0,
    next_attempt_at: 0,
    created_at: now.toISOString(),
  });
}

/**
 * Kopie an einem anderen Ort, zum Hochladen vorgemerkt (liegt sie auf dem Server schon, gilt das als erledigt).
 * false = Die Datei liegt nicht auf diesem Gerät. Gibt es nur noch das Ziel, genügt das.
 */
export async function copyFile(db: HomebaseDB, from: string, to: string, now = new Date()): Promise<boolean> {
  const file = (await db._files.get(from)) ?? (await db._files.get(to));
  if (!file) return false;
  await putNewFile(db, to, file, now);
  await db._files.update(to, { copied: true });
  return true;
}

/** Datei zum Löschen vormerken (nach FILE_DELETE_DELAY_MS) */
export async function scheduleFileDelete(db: HomebaseDB, path: string, now = Date.now(), delay = FILE_DELETE_DELAY_MS) {
  await db._file_deletes.put({ path, due_at: now + delay, attempts: 0, next_attempt_at: 0 });
}

/** Vorgemerkte Löschung zurücknehmen („Rückgängig“) */
export async function cancelFileDelete(db: HomebaseDB, path: string) {
  await db._file_deletes.delete(path);
}

/** Noch nicht hochgeladene Datei zurückhalten: bleibt auf dem Gerät sichtbar, geht aber nicht mehr auf den Server */
export async function holdFile(db: HomebaseDB, path: string) {
  if ((await db._files.get(path))?.upload === 1) await db._files.update(path, { upload: 0, held: true });
}

/** Doch gebraucht: eine zurückgehaltene Datei wieder zum Hochladen vormerken */
export async function releaseFile(db: HomebaseDB, path: string) {
  if ((await db._files.get(path))?.held) await db._files.update(path, { upload: 1, held: false, attempts: 0, next_attempt_at: 0 });
}

/** Anzahl Dateien, die noch hochgeladen werden müssen (für das Sync-Symbol) */
export function pendingUploads(db: HomebaseDB): Promise<number> {
  return db._files.where('upload').equals(1).count();
}

/**
 * `stampColumn`: Spalte, in der der Aufnahmezeitpunkt steht (z. B. image_taken_at am Lagerort). Sie wird mit dem
 * Bild gesetzt bzw. geleert und bei „Rückgängig“ zurückgesetzt.
 */
export type ImageChange = {
  table: string;
  id: string;
  previous: string | null;
  current: string | null;
  stamp?: { column: string; previous: string | null };
};

/** putRow prüft in household_members die Gast-Sperre (Phase 7b): die Tabelle gehört mit in die Transaktion */
function memberTable(db: HomebaseDB) {
  return db.tables.some((table) => table.name === 'household_members') ? [db.rows('household_members')] : [];
}

/**
 * Führt die Bild-Änderung eines Dialogs aus. Die Zeile muss im Haushalt `householdId` liegen.
 * Ein ersetztes oder entferntes Bild wird erst nach einer Wartezeit gelöscht (siehe undoImageChange).
 * Rückgabe: null, wenn sich nichts geändert hat.
 */
export async function applyImageDraft(
  db: HomebaseDB,
  target: { table: string; id: string; householdId: string; folder: FileFolder; stampColumn?: string },
  draft: ImageDraft | undefined,
  now = new Date(),
): Promise<ImageChange | null> {
  if (!draft || draft.kind === 'keep') return null;
  const row = (await db.rows(target.table).get(target.id)) as (SyncRow & { image_path?: string | null }) | undefined;
  if (!row) return null;
  const previous = row.image_path ?? null;
  const stamp = target.stampColumn
    ? { column: target.stampColumn, previous: ((row as Record<string, unknown>)[target.stampColumn] as string | null | undefined) ?? null }
    : undefined;
  if (draft.kind === 'remove' && !previous) return null;

  const current = draft.kind === 'new' ? newFilePath(target.householdId, target.folder, draft.image.ext) : null;
  // alles oder nichts: Datei, Zeile (mit Outbox) und vorgemerkte Löschung in einer Transaktion
  await db.transaction('rw', [db._files, db._file_deletes, db._outbox, db.rows(target.table), ...memberTable(db)], async () => {
    // erst die Datei, dann die Zeile: so zeigt die Zeile nie auf ein Bild, das dieses Gerät nicht hat
    if (draft.kind === 'new' && current) await putNewFile(db, current, draft.image, now);
    const fields: Record<string, unknown> = { image_path: current };
    if (stamp) fields[stamp.column] = current ? now.toISOString() : null;
    await updateRow(db, target.table, target.id, fields, now);
    if (previous) await scheduleFileDelete(db, previous, now.getTime());
  });
  notifyLocalChange();
  return { table: target.table, id: target.id, previous, current, ...(stamp ? { stamp } : {}) };
}

/**
 * „Rückgängig“: altes Bild wieder setzen, seine Löschung abbrechen, das neue Bild zum Löschen vormerken.
 * Ist das alte Bild schon gelöscht (Löschung erledigt), wird nichts geändert: die Zeile soll nie auf
 * eine Datei zeigen, die es nicht mehr gibt.
 */
export async function undoImageChange(db: HomebaseDB, change: ImageChange, now = new Date()) {
  await db.transaction('rw', [db._files, db._file_deletes, db._outbox, db.rows(change.table), ...memberTable(db)], async () => {
    if (change.previous) {
      const stillThere = (await db._file_deletes.get(change.previous)) ?? (await db._files.get(change.previous));
      if (!stillThere) throw new AppError('files.undoTooLate');
    }
    const fields: Record<string, unknown> = { image_path: change.previous };
    if (change.stamp) fields[change.stamp.column] = change.previous ? change.stamp.previous : null;
    await updateRow(db, change.table, change.id, fields, now);
    if (change.previous) await cancelFileDelete(db, change.previous);
    if (change.current) await scheduleFileDelete(db, change.current, now.getTime(), 0);
  });
  notifyLocalChange();
}
