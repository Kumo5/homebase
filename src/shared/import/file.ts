import { EXPORT_FORMAT, EXPORT_VERSION } from '@/shared/db/exportData';
import { AppError } from '@/shared/errors/errors';
import { uuid } from './read';
import type { FileRow } from './types';

/** Größer wird kein echter Export (Fotos sind nicht dabei); schützt das Gerät vor Riesendateien */
export const MAX_FILE_BYTES = 20 * 1024 * 1024;
export const MAX_FILE_ROWS = 20_000;

export type ImportFile = {
  exportedAt: string | null;
  householdId: string;
  tables: ReadonlyMap<string, FileRow[]>;
};

/** Nullzeichen und halbe Emojis nimmt Postgres nicht an */
const clean = (_key: string, value: unknown): unknown =>
  typeof value === 'string'
    ? value.replace(/\u0000/g, '').replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '')
    : value;

const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

/** Liest einen HOMEBASE-Export. Prüft nur den Rahmen; die einzelnen Zeilen prüft der Plan. */
export function parseExport(json: string): ImportFile {
  let data: unknown;
  try {
    data = JSON.parse(json.replace(/^\uFEFF/, ''), clean);
  } catch (error) {
    throw new AppError('import.error.format', { cause: error });
  }
  if (!isRecord(data) || data.format !== EXPORT_FORMAT || !isRecord(data.tables)) throw new AppError('import.error.format');
  if (typeof data.version !== 'number' || data.version < 1) throw new AppError('import.error.format');
  if (data.version > EXPORT_VERSION) throw new AppError('import.error.version');
  const householdId = uuid(data.household_id);
  if (!householdId) throw new AppError('import.error.format');

  const tables = new Map<string, FileRow[]>();
  let count = 0;
  for (const [table, rows] of Object.entries(data.tables)) {
    if (!Array.isArray(rows)) throw new AppError('import.error.format');
    count += rows.length;
    if (count > MAX_FILE_ROWS) throw new AppError('import.error.tooBig');
    const seen = new Set<string>();
    const result: FileRow[] = [];
    for (const row of rows) {
      const id = isRecord(row) ? uuid(row.id) : null;
      if (!id || seen.has(id)) continue;
      seen.add(id);
      result.push({ ...(row as Record<string, unknown>), id });
    }
    tables.set(table, result);
  }
  const at = typeof data.exported_at === 'string' && !Number.isNaN(Date.parse(data.exported_at)) ? data.exported_at : null;
  return { exportedAt: at, householdId, tables };
}
