import { EXPORT_FORMAT, EXPORT_VERSION } from '@/shared/db/exportData';
import { AppError } from '@/shared/errors/errors';
import { checkPhoto } from '@/shared/files/photoCheck';
import { IMAGE_MAX_BYTES } from '@/shared/files/resizeImage';
import type { PreparedImage } from '@/shared/files/types';
import { openZip, type ZipEntry } from '@/shared/lib/zip';
import { uuid } from './read';
import type { FileRow } from './types';

/** Größer wird kein echter Export (ohne Fotos); schützt das Gerät vor Riesendateien. Der Export prüft dieselben Grenzen. */
export const MAX_FILE_BYTES = 20 * 1024 * 1024;
export const MAX_FILE_ROWS = 20_000;
/** Alle Fotos zusammen */
export const MAX_PHOTO_BYTES = 200 * 1024 * 1024;
/** Ordner der Fotos in der ZIP-Datei, darin die Pfade der App */
export const PHOTO_FOLDER = 'fotos';

export type ImportFile = {
  exportedAt: string | null;
  householdId: string;
  tables: ReadonlyMap<string, FileRow[]>;
  /** Pfad → Foto; leer bei einer JSON-Datei */
  photos: ReadonlyMap<string, PreparedImage>;
  /** Fotos in der Datei, die sich nicht lesen lassen */
  brokenPhotos: number;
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
  return { exportedAt: at, householdId, tables, photos: new Map(), brokenPhotos: 0 };
}

/** Liest eine Sicherung: ZIP mit Fotos oder die JSON-Datei allein */
export async function readBackup(file: Blob): Promise<ImportFile> {
  const [first, second] = new Uint8Array(await file.slice(0, 2).arrayBuffer());
  const isZip = first === 0x50 && second === 0x4b; // „PK“
  if (file.size > MAX_FILE_BYTES + (isZip ? MAX_PHOTO_BYTES * 1.1 : 0)) throw new AppError('import.error.tooBig');
  if (!isZip) return parseExport(await file.text());

  const broken = (cause: unknown) => new AppError('import.error.format', { cause });
  // Neu gepackt steckt oft noch ein Ordner darum; macOS legt eigene Begleitdateien dazu
  const entries = (await openZip(file).catch((error: unknown) => Promise.reject(broken(error)))).filter((e) => !/(^|\/)(__MACOSX\/|\._)/.test(e.name));
  const texts = entries.filter((e) => /\.json$/i.test(e.name));
  if (texts.length !== 1) throw broken('JSON-Dateien: ' + texts.length);
  if (texts[0]!.size > MAX_FILE_BYTES) throw new AppError('import.error.tooBig');
  const json = await texts[0]!.read(MAX_FILE_BYTES).catch((error: unknown) => Promise.reject(broken(error)));
  const content = parseExport(new TextDecoder().decode(json));

  // Der Ordner liegt immer neben der JSON-Datei
  const folder = texts[0]!.name.replace(/[^/]*$/, '') + PHOTO_FOLDER + '/';
  const found = entries.flatMap((entry): [string, ZipEntry][] => (entry.name.startsWith(folder) && !entry.name.endsWith('/') ? [[entry.name.slice(folder.length), entry]] : []));
  if (found.reduce((sum, [, entry]) => sum + entry.size, 0) > MAX_PHOTO_BYTES) throw new AppError('import.error.tooBig');
  const photos = new Map<string, PreparedImage>();
  let brokenPhotos = 0;
  for (const [path, entry] of found) {
    const photo = await entry.read(IMAGE_MAX_BYTES).then(checkPhoto, () => null);
    if (photo) photos.set(path, photo);
    else brokenPhotos++;
  }
  return { ...content, photos, brokenPhotos };
}
