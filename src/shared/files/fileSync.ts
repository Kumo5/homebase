import type { HomebaseDB } from '@/shared/db/database';
import { backoffDelay } from '@/shared/sync/backoff';
import { TransportError, type ErrorKind, type SyncRunResult } from '@/shared/sync/types';
import { releaseFile } from './store';
import type { FileTransport } from './types';

/**
 * Abgleich der Dateien mit dem Server (docs/SYNC.md Abschnitt 7a). Im Sync-Lauf: Hochladen VOR den Datenzeilen,
 * Löschen DANACH (dann kennt der Server schon die neuen Zeilen dieses Geräts):
 *   1. Hochladen: alle Dateien mit upload = 1 (älteste zuerst)
 *   2. Löschen:   vorgemerkte Dateien, deren Wartezeit abgelaufen ist und auf die keine Zeile mehr zeigt,
 *                 weder hier auf dem Gerät noch auf dem Server (auch keine gelöschte Zeile)
 * Dazu kommt das Herunterladen bei Bedarf (ensureLocal), wenn ein Bild angezeigt werden soll.
 * Fehler: offline/abgemeldet → Lauf beenden, später weiter. Sonst Wartezeit wie bei den Daten (backoff).
 */

export type FileRunResult = { ok: boolean; uploaded: number; removed: number; errorKind?: ErrorKind; error?: unknown };

export type FileRunOptions = { uploads?: boolean; deletes?: boolean };

/**
 * Tabelle → Spalte, in deren Text Dateien stehen (Notizen). Gelöschte Zeilen zählen hier nicht: Eine privat gestellte
 * Notiz behält ihren Text als gelöschte Zeile, ihre gemeinsamen Fotos sollen trotzdem verschwinden.
 */
export type TextColumns = Readonly<Record<string, string>>;

export type FileSync = {
  /** Ohne Angabe beides; DataProvider ruft erst { deletes: false }, nach den Daten { uploads: false } */
  run(options?: FileRunOptions): Promise<FileRunResult>;
  /** Lädt ein Bild, das dieses Gerät noch nicht hat. Schlägt das fehl, frühestens nach RETRY_MS erneut. */
  ensureLocal(path: string, options?: { /** ohne diese Wartezeit */ retry?: boolean }): Promise<void>;
};

/** Nach einem fehlgeschlagenen Download (Datei noch nicht hochgeladen, offline) so lange nicht erneut versuchen */
export const DOWNLOAD_RETRY_MS = 60_000;

const SEVERITY: Record<ErrorKind, number> = { transient: 1, permanent: 2, offline: 3, auth: 4 };

function asTransportError(error: unknown): TransportError {
  if (error instanceof TransportError) return error;
  if (error instanceof TypeError) return new TransportError('offline', error.message, { cause: error });
  return new TransportError('transient', error instanceof Error ? error.message : String(error), { cause: error });
}

/** Zeigt noch eine lokale Zeile (auch eine gelöschte, die per Rückgängig zurückkommen kann) auf diese Datei? */
async function isReferenced(db: HomebaseDB, tables: readonly string[], texts: TextColumns, path: string): Promise<boolean> {
  for (const table of tables) {
    const count = await db
      .rows(table)
      .filter((row) => row.image_path === path)
      .count();
    if (count > 0) return true;
  }
  for (const [table, column] of Object.entries(texts)) {
    const count = await db
      .rows(table)
      .filter((row) => !row.deleted_at && String(row[column] ?? '').includes(path))
      .count();
    if (count > 0) return true;
  }
  return false;
}

export function createFileSync(options: {
  db: HomebaseDB;
  transport: FileTransport;
  /** Tabellen mit der Spalte image_path */
  imageTables: readonly string[];
  textColumns?: TextColumns;
  /**
   * Zeigt auf dem Server noch eine Zeile (auch eine gelöschte) auf diese Datei? Schützt davor, dass ein anderes
   * Gerät mit einer älteren Fassung der Zeile das Bild zurückbringt, nachdem es gelöscht wurde.
   */
  referencedOnServer?: (path: string) => Promise<boolean>;
  now?: () => number;
  isOnline?: () => boolean;
}): FileSync {
  const { db, transport, imageTables, textColumns = {} } = options;
  const fileTables = [...imageTables, ...Object.keys(textColumns)];
  const now = options.now ?? (() => Date.now());
  const isOnline = options.isOnline ?? (() => (typeof navigator === 'undefined' ? true : navigator.onLine));
  let running: Promise<FileRunResult> = Promise.resolve({ ok: true, uploaded: 0, removed: 0 });
  const retryAt = new Map<string, number>();
  const loading = new Map<string, Promise<void>>();

  async function runOnce({ uploads: doUploads = true, deletes: doDeletes = true }: FileRunOptions): Promise<FileRunResult> {
    const result: FileRunResult = { ok: true, uploaded: 0, removed: 0 };
    const fail = (error: TransportError) => {
      result.ok = false;
      if (!result.errorKind || SEVERITY[error.kind] > SEVERITY[result.errorKind]) {
        result.errorKind = error.kind;
        result.error = error;
      }
    };
    const stop = (kind: ErrorKind) => kind === 'offline' || kind === 'auth';

    // Dateien, deren Löschung schon fällig ist (z. B. per Rückgängig verworfen), gar nicht erst hochladen
    const dueDeletes = new Set(
      (await db._file_deletes.toArray()).filter((d) => d.due_at <= now()).map((d) => d.path),
    );
    const uploads = (doUploads ? await db._files.where('upload').equals(1).toArray() : [])
      .filter((f) => !dueDeletes.has(f.path))
      .sort((a, b) => a.created_at.localeCompare(b.created_at));
    for (const file of uploads) {
      // wartet nach einem Fehler: zählt weiter als „wartet auf Übertragung“ (Sync-Symbol)
      if (file.next_attempt_at > now()) continue;
      try {
        await transport.upload(file.path, file.data, file.type);
        await db._files.update(file.path, { upload: 0, attempts: 0, next_attempt_at: 0, last_error: undefined });
        result.uploaded++;
      } catch (error) {
        const te = asTransportError(error);
        fail(te);
        if (stop(te.kind)) return result;
        const attempts = file.attempts + 1;
        await db._files.update(file.path, { attempts, next_attempt_at: now() + backoffDelay(attempts), last_error: te.message });
      }
    }

    if (!doDeletes) return result;
    // Warten noch Bild-Zeilen dieses Geräts auf das Hochladen, kennt der Server deren Stand nicht:
    // dann nicht löschen (der Server-Check wäre veraltet), beim nächsten Lauf erneut
    if (fileTables.length && (await db._outbox.where('table').anyOf(fileTables).count()) > 0) return result;
    const deletes = await db._file_deletes.toArray();
    for (const entry of deletes) {
      if (entry.due_at > now() || entry.next_attempt_at > now()) continue;
      if (await isReferenced(db, imageTables, textColumns, entry.path)) {
        // wird doch noch gebraucht (z. B. Rückgängig auf einem anderen Weg): nicht löschen
        await db._file_deletes.delete(entry.path);
        await releaseFile(db, entry.path);
        continue;
      }
      // noch nicht hochgeladen? Dann gab es die Datei auf dem Server nie: nur lokal wegwerfen.
      // Kopien (copyFile) können dort aber von früher liegen
      const local = await db._files.get(entry.path);
      try {
        if (!local?.upload || local.copied) {
          if (options.referencedOnServer && (await options.referencedOnServer(entry.path))) {
            // ein anderes Gerät nutzt das Bild wieder: behalten, Vormerkung streichen
            await db._file_deletes.delete(entry.path);
            await releaseFile(db, entry.path);
            continue;
          }
          await transport.remove(entry.path);
        }
        await db.transaction('rw', db._files, db._file_deletes, async () => {
          const mark = await db._file_deletes.get(entry.path);
          if (mark?.due_at !== entry.due_at) {
            // Währenddessen wieder gebraucht (Rückgängig, Umstellen): behalten und erneut hochladen
            await db._files.update(entry.path, { upload: 1, held: false, attempts: 0, next_attempt_at: 0 });
            return;
          }
          await db._file_deletes.delete(entry.path);
          await db._files.delete(entry.path);
          result.removed++;
        });
      } catch (error) {
        const te = asTransportError(error);
        fail(te);
        if (stop(te.kind)) return result;
        const attempts = entry.attempts + 1;
        await db._file_deletes.update(entry.path, {
          attempts,
          next_attempt_at: now() + backoffDelay(attempts),
          last_error: te.message,
        });
      }
    }
    return result;
  }

  return {
    run(options = {}) {
      // nacheinander, nie gleichzeitig (eine Warteschlange statt eines geteilten Laufs, weil die Optionen abweichen)
      const next = running.catch(() => undefined).then(() => runOnce(options));
      running = next;
      return next;
    },

    async ensureLocal(path, { retry = false } = {}) {
      const running = loading.get(path);
      if (running) return running;
      if ((!retry && (retryAt.get(path) ?? 0) > now()) || !isOnline()) return;
      const work = load(path);
      loading.set(path, work);
      await work;
    },
  };

  async function load(path: string): Promise<void> {
    try {
      if (await db._files.get(path)) return;
      const file = await transport.download(path);
      // put nur, wenn inzwischen nichts Lokales entstanden ist (z. B. dasselbe Bild gerade neu abgelegt)
      await db.transaction('rw', db._files, async () => {
        if (await db._files.get(path)) return;
        await db._files.put({
          path,
          data: file.data,
          type: file.type,
          upload: 0,
          attempts: 0,
          next_attempt_at: 0,
          created_at: new Date(now()).toISOString(),
        });
      });
      retryAt.delete(path);
    } catch {
      retryAt.set(path, now() + DOWNLOAD_RETRY_MS);
    } finally {
      loading.delete(path);
    }
  }
}

/** Ergebnis von Datei- und Datenabgleich zusammenfassen: der schwerere Fehler zählt */
export function combineResults(rows: SyncRunResult, files: FileRunResult): SyncRunResult {
  if (files.ok) return rows;
  const takeFiles = !rows.errorKind || (files.errorKind !== undefined && SEVERITY[files.errorKind] > SEVERITY[rows.errorKind]);
  return {
    ...rows,
    ok: false,
    errorKind: takeFiles ? files.errorKind : rows.errorKind,
    error: takeFiles ? files.error : rows.error,
  };
}
