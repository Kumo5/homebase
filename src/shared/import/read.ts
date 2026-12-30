import { SORT_STEP } from '@/shared/catalog/order';
import { nameKey } from '@/shared/catalog/names';
import type { SyncRow } from '@/shared/sync/types';
import type { FileFolder } from '@/shared/files/store';
import { Blocked, type PhotoRule, type PlaceContext } from './types';

/** Kleine Helfer zum Lesen fremder Zeilen: im Zweifel leer oder „lässt sich nicht übernehmen“, nie ein halber Wert */

export const textOrNull = (value: unknown, max: number): string | null => {
  const text = typeof value === 'string' ? value.trim() : '';
  if (!text) return null;
  if ([...text].length > max) throw new Blocked('broken');
  return text;
};

export const text = (value: unknown, max: number): string => {
  const result = textOrNull(value, max);
  if (!result) throw new Blocked('broken');
  return result;
};

/** Dieselbe Grenze wie in der Datenbank (0 < Menge <= 100000) */
export const quantity = (value: unknown): number | null => {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'number' || !(value > 0) || value > 100000) throw new Blocked('broken');
  return value;
};

export const icon = (value: unknown): string | null => (typeof value === 'string' && value.length >= 1 && value.length <= 40 ? value : null);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const uuid = (value: unknown): string | null => {
  const id = typeof value === 'string' ? value.toLowerCase() : '';
  return UUID.test(id) ? id : null;
};

const FIRST_TIME = Date.UTC(2000, 0, 2);
/** Zeitpunkt aus der Datei, höchstens jetzt; unlesbar oder vor 2000 (nimmt die Datenbank nicht an) = null */
export const pastTime = (value: unknown, now: Date): string | null => {
  const time = typeof value === 'string' ? Date.parse(value) : NaN;
  if (Number.isNaN(time) || time < FIRST_TIME) return null;
  return new Date(Math.min(time, now.getTime())).toISOString();
};

/** Foto in `image_path`; `stamp` = Spalte mit dem Aufnahmezeitpunkt */
export const imagePhoto = (folder: FileFolder, stamp?: string): PhotoRule => ({
  // Aufnahmen gibt es nur in Notizen
  paths: (row) => (typeof row.image_path === 'string' && !/\.(?:m4a|webm)$/.test(row.image_path) ? [row.image_path] : []),
  fields(file, next, ctx) {
    const path = next(file.image_path);
    return path ? { image_path: path, ...(stamp ? { [stamp]: pastTime(file[stamp], ctx.now) } : {}) } : {};
  },
  place: (name, _content, { householdId }) => `${householdId}/${folder}/${name}`,
  fillsGaps: true,
});

export const byName = (row: Record<string, unknown>): string => nameKey(String(row.name ?? ''));

/** Ans Ende, in der Reihenfolge der Datei */
export const atEnd = (content: Record<string, unknown>, { live }: PlaceContext): Record<string, unknown> => ({
  ...content,
  sort_order: maxPlace(live) + SORT_STEP,
});

export const maxPlace = (rows: readonly SyncRow[]): number =>
  rows.reduce((max, r) => (typeof r.sort_order === 'number' ? Math.max(max, r.sort_order) : max), 0);
