import type { SyncRow, SyncTableConfig } from '@/shared/sync/types';
import type { HomebaseDB } from './database';

/**
 * JSON-Export (Phase 3c, Einstellungen): eine Sicherung der Daten des AKTIVEN Haushalts zum Mitnehmen.
 * Funktioniert offline (liest nur die lokale Datenbank). Gelöschte Zeilen und interne Tabellen (_outbox …)
 * kommen nicht mit. Es gibt bewusst (noch) keinen Import.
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

export async function buildExport(
  db: HomebaseDB,
  tables: readonly SyncTableConfig[],
  householdId: string,
  userId: string,
  now = new Date(),
): Promise<ExportFile> {
  const result: Record<string, SyncRow[]> = {};
  for (const cfg of tables) {
    const rows = await db.rows(cfg.name).toArray();
    result[cfg.name] = rows
      .filter((r) => !r.deleted_at && belongsTo(cfg.name, r, householdId, userId))
      .sort((a, b) => String(a.created_at ?? '').localeCompare(String(b.created_at ?? '')) || a.id.localeCompare(b.id));
  }
  return {
    format: EXPORT_FORMAT,
    version: EXPORT_VERSION,
    exported_at: now.toISOString(),
    household_id: householdId,
    tables: result,
  };
}

/** Dateiname mit lokalem Datum: homebase-export-2026-12-14.json */
export function exportFileName(now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `homebase-export-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}.json`;
}

/** Datei im Browser speichern (Download), ohne Server */
export function downloadJson(fileName: string, data: unknown): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
