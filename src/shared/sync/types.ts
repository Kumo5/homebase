import type { z } from 'zod';
import type { HomebaseDB } from '@/shared/db/database';

/** Jede synchronisierte Zeile hat mindestens diese Felder (Standardmuster: docs/DATENBANK.md, Abschnitt 2). */
export type SyncRow = {
  id: string;
  /** Zeitpunkt der letzten Änderung (Geräteuhr) – Grundlage für „last write wins“ */
  updated_at: string;
  /** vom Server gesetzt; lokal neu angelegte Zeilen haben ihn noch nicht */
  server_updated_at?: string | null;
  [column: string]: unknown;
};

/** Anmeldung einer Tabelle bei der Sync-Engine (docs/SYNC.md, Abschnitt 1). */
export type SyncTableConfig = {
  /** gleicher Name lokal (Dexie) und in Supabase (Schema homebase) */
  name: string;
  /** prüft Zeilen vom Server, bevor sie lokal gespeichert werden */
  schema: z.ZodType<SyncRow>;
  /**
   * 'household' = Download nur für den aktuellen Haushalt (Filter household_id),
   * 'user' = der Server filtert selbst über RLS (Fundament-Tabellen)
   */
  scope: 'household' | 'user';
  /**
   * Fremdschlüssel: Spalte → Tabelle, auf die sie verweist (z. B. { list_id: 'shopping_lists' }).
   * Die Engine prüft beim Start, dass jede dieser Tabellen VOR dieser hochgeladen wird
   * (`checkUploadOrder`). household_id muss nicht eingetragen werden: das Fundament steht immer vorn.
   */
  references?: Record<string, string>;
  /**
   * Spalte aus `references`: Diese Zeilen sind ein Teil der Elternzeile und ohne sie bedeutungslos. Ist sie gelöscht, zählen sie
   * für Export und „Privates vorhanden?“ nicht mehr mit.
   */
  partOf?: string;
  /**
   * Nur für Eigentümer und Mitglieder: Gäste bekommen diese Zeilen nie, auch der Server gibt sie nicht heraus. Wird jemand
   * zum Gast, löscht das Gerät sie samt Stand (purge.ts), damit bei einer Rückkehr alles wieder vollständig lädt.
   */
  membersOnly?: boolean;
  /** zusätzliche lokale Indizes, z. B. ['household_id'] */
  indexes?: string[];
  /**
   * Darf diese Zeile über den normalen Upload zum Server? Fehlt die Angabe: ja.
   * Für Zeilen, die der Server nur über geprüfte Funktionen ändern lässt (z. B. Mitgliedschaften in
   * gemeinsamen Haushalten, 0011): Die Engine schickt sie nie, entfernt sie aus der Outbox und holt die
   * Server-Fassung zurück (docs/SYNC.md, Abschnitt 4e). So bleibt nichts dauerhaft in der Warteschlange hängen.
   */
  uploadable?: (row: SyncRow) => boolean;
  /**
   * Wartet diese lokale Fassung noch auf den Upload, darf der Download sie nie überschreiben, auch nicht mit einer
   * neueren Fassung vom Server (z. B. eine gerade privat gestellte Aufgabe, docs/SYNC.md 4b). Die Datenbank
   * entscheidet dann beim Upload, was gilt.
   */
  keepPending?: (local: SyncRow) => boolean;
  /**
   * Zwei Fassungen derselben Zeile treffen aufeinander, und eine davon geht gleich verloren (docs/SYNC.md 4f): `mine` wartet
   * hier auf den Upload, `server` hat dieses Gerät noch nicht gesehen (null = unbekannt, `mine` ist aber überholt).
   * Wird aufgerufen, BEVOR eine die andere ersetzt, in derselben Transaktion (Tabelle, household_members, _outbox, _meta).
   * Rückgabe 'server': Der Server nähme `mine` nicht an, auch wenn sie neuer ist; dann gilt seine Fassung sofort.
   */
  onCollision?: (db: HomebaseDB, mine: SyncRow, server: SyncRow | null) => Promise<'server' | 'newer'>;
  /** Offline-Stufe (docs/SYNC.md, Abschnitt 7). Technisch gleich, nur die Anzeige unterscheidet sich. */
  offline?: 'full' | 'queued';
};

/** Spalten, die das Gerät nie hochlädt (created_by: docs/SYNC.md 4a; server_updated_at setzt der Server). */
export const SERVER_ONLY_COLUMNS = ['created_by', 'server_updated_at'] as const;

export type ErrorKind = 'offline' | 'auth' | 'transient' | 'permanent';

/** Fehler beim Datenaustausch, schon eingeordnet: Wie soll die Engine reagieren? */
export class TransportError extends Error {
  readonly kind: ErrorKind;
  readonly code?: string;
  readonly status?: number;

  constructor(kind: ErrorKind, message: string, options?: { code?: string; status?: number; cause?: unknown }) {
    super(message, { cause: options?.cause });
    this.name = 'TransportError';
    this.kind = kind;
    this.code = options?.code;
    this.status = options?.status;
  }
}

export type AcceptedRow = { id: string; updated_at: string; server_updated_at?: string | null };

/** Der Weg zum Server. In der App: Supabase. In Tests: ein nachgebauter Server im Speicher. */
export type SyncTransport = {
  /** Upsert (onConflict: id). Rückgabe: die Zeilen, die der Server angenommen hat. */
  upsert(table: string, rows: Record<string, unknown>[]): Promise<AcceptedRow[]>;
  /**
   * Änderungen seit `since`, sortiert nach (server_updated_at, id).
   * `after` = letzte Zeile der vorigen Seite (Blättern ohne Lücken bei gleicher Uhrzeit).
   */
  fetchChanges(
    table: string,
    options: {
      since: string | null;
      after: { ts: string; id: string } | null;
      limit: number;
      householdId?: string;
    },
  ): Promise<SyncRow[]>;
  /** bestimmte Zeilen holen (nach einem verlorenen Konflikt die gewinnende Fassung) */
  fetchRows(table: string, ids: string[]): Promise<SyncRow[]>;
};

export type OutboxEntry = {
  table: string;
  row_id: string;
  /** updated_at der Fassung, die hochgeladen werden soll */
  updated_at: string;
  attempts: number;
  /** Zeitpunkt (ms), ab dem der nächste Versuch erlaubt ist */
  next_attempt_at: number;
  last_error?: string;
  error_kind?: ErrorKind;
};

export type ConflictEntry = {
  id?: number;
  table: string;
  row_id: string;
  /** wo der Konflikt bemerkt wurde */
  detected: 'upload' | 'download';
  /** die verlorene (lokale) Fassung */
  lost: SyncRow;
  /** updated_at der gewinnenden Fassung, sofern bekannt */
  winner_updated_at: string | null;
  at: string;
};

export type SyncStateEntry = {
  /** Tabellenname, bei Haushalts-Tabellen `<tabelle>@<haushalt>` (seit Phase 7a) */
  table: string;
  /** größtes gesehenes server_updated_at */
  cursor: string | null;
  last_success_at: string | null;
};

export type MetaEntry = { key: string; value: unknown };

export type SyncRunResult = {
  /** true = alles erledigt, was gerade möglich war */
  ok: boolean;
  uploaded: number;
  downloaded: number;
  conflicts: number;
  /** schwerwiegendster Fehler dieses Laufs */
  errorKind?: ErrorKind;
  error?: unknown;
};
