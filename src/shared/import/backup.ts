import type { HomebaseDB } from '@/shared/db/database';
import type { ExportFile } from '@/shared/db/exportData';
import type { FileSync } from '@/shared/files/fileSync';
import { writeZip } from '@/shared/lib/zip';
import { MAX_FILE_BYTES, MAX_FILE_ROWS, MAX_PHOTO_BYTES, PHOTO_FOLDER } from './file';
import type { ImportRules } from './types';

/** Sicherung mit Fotos: der JSON-Export und dazu alle Fotos, auf die seine Einträge zeigen, in einer ZIP-Datei */

/** Fotos der exportierten Einträge. Private stehen nur darin, wenn auch die privaten Einträge mitkommen. */
export const photosIn = (file: ExportFile, rules: ImportRules): string[] => [
  ...new Set(Object.entries(file.tables).flatMap(([table, rows]) => rows.flatMap((row) => rules[table]?.photos?.paths(row) ?? []))),
];

/** Größe in Byte, geschätzt nach denen, die schon auf dem Gerät liegen; null = keines da */
export async function photoSize(db: HomebaseDB, paths: readonly string[]): Promise<number | null> {
  let known = 0;
  let sum = 0;
  for (const path of paths) {
    const local = await db._files.get(path);
    if (!local) continue;
    known++;
    sum += local.data.byteLength;
  }
  return known ? (sum / known) * paths.length : null;
}

export const PHOTOS_AT_ONCE = 6;

export type Backup =
  | { kind: 'ready'; blob: Blob }
  /** So viele Fotos ließen sich nicht laden */
  | { kind: 'missing'; count: number }
  | { kind: 'photosTooBig' }
  /** Ließe sich nicht wieder einlesen, auch ohne Fotos */
  | { kind: 'rowsTooMany' };

export async function buildBackup(
  db: HomebaseDB,
  files: Pick<FileSync, 'ensureLocal'>,
  file: ExportFile,
  name: string,
  paths: readonly string[],
  { skipMissing = false, ignoreLimit = false }: { skipMissing?: boolean; ignoreLimit?: boolean } = {},
): Promise<Backup> {
  const json = new Blob([JSON.stringify(file, null, 2)], { type: 'application/json' });
  const rows = Object.values(file.tables).reduce((sum, list) => sum + list.length, 0);
  if (!ignoreLimit && (rows > MAX_FILE_ROWS || json.size > MAX_FILE_BYTES)) return { kind: 'rowsTooMany' };
  if (!paths.length) return { kind: 'ready', blob: json };

  const photos = new Map<string, ArrayBuffer>();
  let size = 0;
  for (let i = 0; i < paths.length; i += PHOTOS_AT_ONCE) {
    const some = paths.slice(i, i + PHOTOS_AT_ONCE);
    await Promise.all(some.map((path) => files.ensureLocal(path, { retry: true })));
    for (const path of some) {
      const local = await db._files.get(path);
      if (!local) continue;
      photos.set(path, local.data);
      size += local.data.byteLength;
      if (size > MAX_PHOTO_BYTES) return { kind: 'photosTooBig' };
    }
  }
  const missing = paths.length - photos.size;
  if (missing && !skipMissing) return { kind: 'missing', count: missing };
  const data = new Uint8Array(await json.arrayBuffer());
  return {
    kind: 'ready',
    blob: writeZip([{ name, data }, ...[...photos].map(([path, photo]) => ({ name: `${PHOTO_FOLDER}/${path}`, data: new Uint8Array(photo) }))]),
  };
}
