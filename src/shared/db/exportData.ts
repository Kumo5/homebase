import type { SyncRow, SyncTableConfig } from '@/shared/sync/types';
import type { HomebaseDB } from './database';

/**
 * JSON-Export (Phase 3c, Einstellungen): eine Sicherung der Daten des AKTIVEN Haushalts zum Mitnehmen. Mit Fotos: shared/import/backup.
 * Funktioniert offline (liest nur die lokale Datenbank). Gelöschte Zeilen und interne Tabellen (_outbox …)
 * kommen nicht mit. Private Einträge nur auf ausdrücklichen Wunsch (docs/VISION.md 1a). Einlesen: shared/import.
 * Ausnahme bei Gelöschtem: vergessene Artikel, die noch auf einer Liste oder im Vorrat stehen. Ohne sie hätte der Eintrag
 * in der Datei keinen Namen.
 */

export const EXPORT_FORMAT = 'homebase-export';
export const EXPORT_VERSION = 1;

export type ExportFile = {
  format: typeof EXPORT_FORMAT;
  version: number;
  exported_at: string;
  household_id: string;
  /** Tabellenname → Zeilen, in Upload-Reihenfolge der App */
  tables: Record<string, SyncRow[]>;
};

/** Gehört die Zeile zum aktiven Haushalt? Fundament-Tabellen haben eigene Regeln (households ohne household_id). */
function belongsTo(table: string, row: SyncRow, householdId: string, userId: string): boolean {
  if (table === 'households') return row.id === householdId;
  if (table === 'profiles') return row.id === userId;
  return row.household_id === householdId;
}

/** Teile gelöschter Zeilen weglassen (`partOf`) */
async function withoutOrphans(db: HomebaseDB, cfg: SyncTableConfig, rows: SyncRow[]): Promise<SyncRow[]> {
  const column = cfg.partOf;
  const parent = column ? cfg.references?.[column] : undefined;
  if (!column || !parent || !rows.length) return rows;
  const parents = await db.rows(parent).bulkGet([...new Set(rows.map((r) => String(r[column])))]);
  const alive = new Set(parents.flatMap((p) => (p && !p.deleted_at ? [p.id] : [])));
  return rows.filter((r) => alive.has(String(r[column])));
}

export async function buildExport(
  db: HomebaseDB,
  tables: readonly SyncTableConfig[],
  householdId: string,
  userId: string,
  now = new Date(),
  { includePrivate = false }: { includePrivate?: boolean } = {},
): Promise<ExportFile> {
  const result: Record<string, SyncRow[]> = {};
  /** weggelassene private Zeilen; was auf sie verweist (z. B. Erledigt-Einträge), bleibt auch weg */
  const hidden = new Set<string>();
  for (const cfg of tables) {
    const all = (await db.rows(cfg.name).toArray()).filter((r) => belongsTo(cfg.name, r, householdId, userId));
    const rows = await withoutOrphans(db, cfg, all);
    if (!includePrivate) {
      const links = Object.keys(cfg.references ?? {});
      for (const r of rows) {
        if (r.visibility === 'private' || links.some((column) => hidden.has(String(r[column])))) hidden.add(r.id);
      }
    }
    result[cfg.name] = rows
      .filter((r) => !r.deleted_at && !hidden.has(r.id))
      .sort((a, b) => String(a.created_at ?? '').localeCompare(String(b.created_at ?? '')) || a.id.localeCompare(b.id));
  }
  if (result.items) {
    const known = new Set(result.items.map((r) => r.id));
    const used = new Set(Object.values(result).flatMap((rows) => rows.map((r) => r.item_id)));
    const forgotten = await db.rows('items').where('household_id').equals(householdId).toArray();
    result.items.push(...forgotten.filter((r) => r.deleted_at && used.has(r.id) && !known.has(r.id)));
  }
  return {
    format: EXPORT_FORMAT,
    version: EXPORT_VERSION,
    exported_at: now.toISOString(),
    household_id: householdId,
    tables: result,
  };
}

/** Hat das Konto in diesem Haushalt private Einträge? (nur dann fragt der Export danach) */
export async function hasPrivateRows(db: HomebaseDB, tables: readonly SyncTableConfig[], householdId: string): Promise<boolean> {
  for (const cfg of tables) {
    if (cfg.scope !== 'household') continue;
    const rows = await db
      .rows(cfg.name)
      .where('household_id')
      .equals(householdId)
      .filter((r) => r.visibility === 'private' && !r.deleted_at)
      .toArray();
    if ((await withoutOrphans(db, cfg, rows)).length) return true;
  }
  return false;
}

/** Dateiname mit lokalem Datum: homebase-export-2026-12-14.json */
export function exportFileName(now = new Date(), ending: 'json' | 'zip' = 'json'): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `homebase-export-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}.${ending}`;
}

/** Datei im Browser speichern (Download), ohne Server */
export function downloadFile(fileName: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  // Safari liest große Dateien erst nach der Rückfrage
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
