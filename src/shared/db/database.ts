import { Dexie, type Table } from 'dexie';
import type { FileDelete, LocalFile } from '@/shared/files/types';
import type {
  ConflictEntry,
  MetaEntry,
  OutboxEntry,
  SyncRow,
  SyncStateEntry,
  SyncTableConfig,
} from '@/shared/sync/types';

/**
 * Version der lokalen Datenbank. **Um 1 erhöhen, sobald eine Tabelle oder ein Index dazukommt**
 * (z. B. wenn ein Modul neue Sync-Tabellen anmeldet). Dexie gleicht die Struktur dann selbst an.
 * Version 14: Wochendienst (0025). Version 13: Rezepte (0023). Version 12: Finanzen (0021). Version 11: Kalender (0020). Version 10: Notizen (0018). Version 9: Kategorien und Putzplan (0017). Version 8: Aufgaben (0016). Version 7: gleiche Struktur, lädt die Mitgliedschaften einmal neu (siehe upgrade unten).
 */
export const LOCAL_DB_VERSION = 14;

/** Je Konto eine eigene Datenbank, damit sich auf einem geteilten Gerät nie Daten mischen. */
export function localDbName(userId: string): string {
  return `homebase-${userId}`;
}

/**
 * Lokale Datenbank (IndexedDB über Dexie). Die Oberfläche liest und schreibt nur hier.
 * Interne Tabellen beginnen mit „_“ (docs/SYNC.md, Abschnitt 2).
 */
export class HomebaseDB extends Dexie {
  _outbox!: Table<OutboxEntry, [string, string]>;
  _sync_state!: Table<SyncStateEntry, string>;
  _conflicts!: Table<ConflictEntry, number>;
  _meta!: Table<MetaEntry, string>;
  /** Bilder: lokale Kopien und Dateien, die noch hochgeladen werden müssen (seit Version 4) */
  _files!: Table<LocalFile, string>;
  /** Bilder, die auf dem Server gelöscht werden sollen (seit Version 4) */
  _file_deletes!: Table<FileDelete, string>;
  /** Konto, dem diese Datenbank gehört (für die Gast-Sperre beim Schreiben, Phase 7b) */
  userId: string | null = null;

  constructor(name: string, tables: readonly SyncTableConfig[], version = LOCAL_DB_VERSION) {
    super(name);
    const stores: Record<string, string> = {
      _outbox: '&[table+row_id], table',
      _sync_state: '&table',
      _conflicts: '++id, at',
      _meta: '&key',
      _files: '&path, upload',
      _file_deletes: '&path',
    };
    for (const t of tables) {
      stores[t.name] = ['&id', 'server_updated_at', ...(t.indexes ?? [])].join(', ');
    }
    this.version(version)
      .stores(stores)
      // Ältere App-Fassungen überspringen Mitgliedschaften gelöschter Konten (user_id leer, 0015), merken sich den
      // Stand aber trotzdem. Nach dem Update deshalb alle Mitgliedschaften neu laden
      // (wenige Zeilen; läuft bei jeder künftigen Versionserhöhung wieder, das ist harmlos).
      .upgrade((tx) => tx.table('_sync_state').delete('household_members'));
  }

  /** Zugriff auf eine synchronisierte Datentabelle */
  rows(table: string): Table<SyncRow, string> {
    return this.table(table);
  }
}

export function openDatabase(userId: string, tables: readonly SyncTableConfig[]): HomebaseDB {
  const db = new HomebaseDB(localDbName(userId), tables);
  db.userId = userId;
  return db;
}

/** Datenzeilen und Bilder, die noch nicht auf dem Server sind (gingen beim Abmelden verloren) */
export async function countPending(db: Dexie): Promise<number> {
  const names = db.tables.map((table) => table.name);
  const rows = names.includes('_outbox') ? await db.table('_outbox').count() : 0;
  const files = names.includes('_files') ? await db.table('_files').where('upload').equals(1).count() : 0;
  return rows + files;
}

/** Löscht die lokale Datenbank eines Kontos (beim Abmelden, docs/SYNC.md Abschnitt 8). */
export async function deleteDatabase(userId: string): Promise<void> {
  await Dexie.delete(localDbName(userId));
}
