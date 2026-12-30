/**
 * Dateien (Phase 3d: Bilder für Artikel und Kategorien). Konzept: docs/SYNC.md Abschnitt 7a, docs/DATENBANK.md §6.
 *
 * In den Datenzeilen steht nur der Pfad (`image_path`). Die Datei selbst liegt
 *   - auf dem Server im privaten Bucket `homebase-files`,
 *   - auf dem Gerät in der lokalen Tabelle `_files` (Kopie zum Anzeigen, auch offline).
 * Ein neues Bild wartet in `_files` mit `upload = 1`, bis es hochgeladen ist.
 * Nicht mehr gebrauchte Dateien kommen in `_file_deletes` und werden nach einer Wartezeit gelöscht.
 */

/** Lokale Kopie einer Datei. ArrayBuffer statt Blob: wird von allen Browsern zuverlässig gespeichert. */
export type LocalFile = {
  path: string;
  data: ArrayBuffer;
  type: string;
  /** 1 = muss noch hochgeladen werden (Zahl statt boolean, damit es als Dexie-Index taugt) */
  upload: 0 | 1;
  attempts: number;
  /** Zeitpunkt (ms), ab dem der nächste Versuch erlaubt ist */
  next_attempt_at: number;
  last_error?: string;
  /** Kopie aus einem anderen Ordner: kann auf dem Server von früher schon liegen, auch wenn upload = 1 ist */
  copied?: boolean;
  /** Zurückgehalten: nie hochgeladen und wohl nicht mehr gebraucht (upload = 0). Wird sie doch gebraucht, holt releaseFile das nach. */
  held?: boolean;
  created_at: string;
};

/** Datei, die auf dem Server gelöscht werden soll (frühestens ab due_at, wegen „Rückgängig“) */
export type FileDelete = {
  path: string;
  due_at: number;
  attempts: number;
  next_attempt_at: number;
  last_error?: string;
};

/** Der Weg zum Datei-Speicher. In der App: Supabase Storage. In Tests: ein Speicher im Arbeitsspeicher. */
export type FileTransport = {
  /** Hochladen. Gibt es die Datei schon (zweiter Versuch nach Funkloch), gilt das als Erfolg. */
  upload(path: string, data: ArrayBuffer, type: string): Promise<void>;
  /** Herunterladen. Fehlt die Datei (noch nicht hochgeladen), wirft es einen Fehler. */
  download(path: string): Promise<{ data: ArrayBuffer; type: string }>;
  /** Löschen. Fehlt die Datei schon, ist das kein Fehler. */
  remove(path: string): Promise<void>;
};

/** Datei, bereit zum Speichern: Bild oder Aufnahme (nur in Notizen, 0026) */
export type PreparedFile = { data: ArrayBuffer; type: string; ext: 'webp' | 'jpg' | 'png' | 'm4a' | 'webm' };

/** Verkleinertes Bild, bereit zum Speichern */
export type PreparedImage = PreparedFile & { ext: 'webp' | 'jpg' | 'png' };

/**
 * Was ein Dialog mit dem Bild vorhat (erst beim Speichern ausgeführt):
 * keep = nichts ändern, new = neues Bild, remove = Bild entfernen.
 */
export type ImageDraft = { kind: 'keep' } | { kind: 'new'; image: PreparedImage } | { kind: 'remove' };
