import type { HomebaseDB } from '@/shared/db/database';
import { addRows, nextUpdatedAt } from '@/shared/db/repository';
import type { FileSync } from '@/shared/files/fileSync';
import { cancelFileDelete, putNewFile, scheduleFileDelete } from '@/shared/files/store';
import { AppError } from '@/shared/errors/errors';
import { compareTs } from '@/shared/sync/time';
import type { SyncRow, SyncTableConfig } from '@/shared/sync/types';
import { PHOTOS_AT_ONCE } from './backup';
import type { ImportFile } from './file';
import { buildRows, fillGaps, isChoice, loadCurrent, planImport, type ImportPlan, type Target } from './plan';
import type { ImportRules } from './types';

/** Merkzettel des letzten Imports auf diesem Gerät, für „Import zurücknehmen“ */
export type ImportReceipt = {
  at: string;
  householdId: string;
  count: number;
  /** So viele fehlende Fotos kamen zu vorhandenen Einträgen */
  gaps?: number;
  /** `photos`: Fotos, die mit der Zeile neu dazukamen */
  rows: { table: string; id: string; updated_at: string; before?: SyncRow; photos?: string[] }[];
  /** Vorhandene Zeilen, die ein Foto bekommen haben */
  filled?: { table: string; id: string; updated_at: string; path: string }[];
};
export const RECEIPT = 'import:last';

export const lastImport = async (db: HomebaseDB): Promise<ImportReceipt | null> =>
  ((await db._meta.get(RECEIPT))?.value as ImportReceipt | undefined) ?? null;

type Setup = { db: HomebaseDB; tables: readonly SyncTableConfig[]; rules: ImportRules; target: Target };

const householdTables = (tables: readonly SyncTableConfig[]) => tables.filter((cfg) => cfg.scope === 'household' || cfg.name === 'household_members');
/** Alles in einer Transaktion: Entweder kommt alles an oder nichts, und niemand ändert dazwischen etwas */
const inOneGo = <T>(db: HomebaseDB, tables: readonly SyncTableConfig[], run: () => Promise<T>) =>
  db.transaction('rw', [...householdTables(tables).map((cfg) => db.rows(cfg.name)), db._outbox, db._meta, db._files, db._file_deletes], run);

export async function previewImport({ db, tables, rules, target }: Setup, file: ImportFile, now = new Date(), lost?: ReadonlySet<string>): Promise<ImportPlan> {
  return planImport(file, tables, rules, await loadCurrent(db, tables, target.householdId), target, now, lost);
}

/** Welche Fotos aus der Datei gehören zu vorhandenen Einträgen, sind aber weder auf dem Gerät noch auf dem Server? Braucht Internet. */
export async function lostPhotos({ db, tables, rules, target }: Setup, file: ImportFile, files: Pick<FileSync, 'ensureLocal'>): Promise<Set<string>> {
  const lost = new Set<string>();
  if (!file.photos.size) return lost;
  const paths = new Set<string>();
  for (const [table, rows] of await loadCurrent(db, tables, target.householdId)) {
    for (const row of rows.values()) {
      if (row.deleted_at) continue;
      for (const path of rules[table]?.photos?.paths(row) ?? []) {
        // Nur im eigenen Haushalt: Dorthin würde die Datei wieder hochgeladen
        if (file.photos.has(path) && path.startsWith(`${target.householdId}/`)) paths.add(path);
      }
    }
  }
  const all = [...paths];
  for (let i = 0; i < all.length; i += PHOTOS_AT_ONCE) await Promise.all(all.slice(i, i + PHOTOS_AT_ONCE).map((path) => files.ensureLocal(path, { retry: true })));
  for (const path of all) if (!(await db._files.where('path').equals(path).count())) lost.add(path);
  return lost;
}

/**
 * Speichert die Auswahl. Vorher wird mit dem Stand von genau jetzt neu gerechnet: Hat sich seit der Vorschau etwas
 * geändert, das die Auswahl betrifft, wird nichts gespeichert (`import.error.changed`).
 */
export async function applyImport(setup: Setup, file: ImportFile, preview: ImportPlan, selection: ReadonlySet<string>, now = new Date()): Promise<ImportReceipt> {
  const { db, tables, rules, target } = setup;
  const expected = buildRows(preview, tables, rules, selection, target, now);
  const lost = new Set([...preview.gaps.values()].filter((gap) => gap.lost).map((gap) => gap.path));
  return inOneGo(db, tables, async () => {
    const plan = await previewImport(setup, file, now, lost);
    let gaps = 0;
    for (const key of selection) {
      if (preview.gaps.has(key)) {
        if (!plan.gaps.has(key)) throw new AppError('import.error.changed');
        gaps++;
        continue;
      }
      const [before, after] = [preview.units.get(key), plan.units.get(key)];
      if (!before || !after || !isChoice(after) || before.state !== after.state || before.targetId !== after.targetId) throw new AppError('import.error.changed');
    }
    const result = buildRows(plan, tables, rules, selection, target, now);
    if (result.count !== expected.count || !(result.count || gaps)) throw new AppError('import.error.changed');

    const touched = <T extends { before: SyncRow; row: SyncRow }>(entry: T): T => ({ ...entry, row: { ...entry.row, updated_at: nextUpdatedAt(entry.before.updated_at, now) } });
    const revived = result.revived.map(touched);
    const fill = fillGaps(plan, rules, selection, target);
    const filled = fill.changed.map(touched);
    // Letzte Prüfung der fertigen Zeilen: Was der Server ablehnte, hinge für immer in der Warteschlange
    const schemas = new Map(tables.map((cfg) => [cfg.name, cfg.schema]));
    const ready = [...result.added.flatMap(({ table, rows }) => rows.map((row) => ({ table, row }))), ...revived, ...filled];
    if (ready.some(({ table, row }) => !schemas.get(table)!.safeParse({ ...row, server_updated_at: row.server_updated_at ?? row.updated_at }).success)) {
      throw new AppError('import.error.row');
    }
    // Erst die Fotos, dann die Zeilen: So zeigt keine auf ein Foto, das dieses Gerät nicht hat
    for (const { path, image } of [...result.photos, ...fill.files]) {
      await putNewFile(db, path, image, now);
      await cancelFileDelete(db, path);
    }
    await addRows(db, target.householdId, result.added, [...revived, ...filled]);
    const photosOf = new Map<string, string[]>();
    for (const { table, id, path } of result.photos) photosOf.set(`${table}:${id}`, [...(photosOf.get(`${table}:${id}`) ?? []), path]);
    const entryOf = (table: string, row: SyncRow, before?: SyncRow) => {
      const photos = photosOf.get(`${table}:${row.id}`);
      return { table, id: row.id, updated_at: row.updated_at, ...(before ? { before } : {}), ...(photos ? { photos } : {}) };
    };
    const receipt: ImportReceipt = {
      at: now.toISOString(),
      householdId: target.householdId,
      count: result.count,
      gaps,
      rows: [
        // Vorlagen bleiben stehen: Der Bereich legte sie beim nächsten Öffnen ohnehin wieder an
        ...result.added.flatMap(({ table, rows }) => rows.filter((r) => r.updated_at === now.toISOString()).map((r) => entryOf(table, r))),
        ...revived.map(({ table, before, row }) => entryOf(table, row, before)),
      ],
      filled: filled.map(({ table, row, path }) => ({ table, id: row.id, updated_at: row.updated_at, path })),
    };
    // Nur verlorene Dateien zurückgebracht: Da gibt es nichts zurückzunehmen, der vorige Import bleibt es
    if (receipt.rows.length || filled.length) await db._meta.put({ key: RECEIPT, value: receipt });
    return receipt;
  });
}

export type UndoResult = {
  removed: number;
  kept: number;
  /** Fotos, die vorhandene Einträge beim Import bekommen haben */
  photosRemoved: number;
  photosKept: number;
};

/** Ohne das hielte auch der gelöschte Eintrag die Datei für immer fest (fileSync.ts) */
const withoutPhoto = (row: SyncRow, before?: SyncRow): SyncRow => ({
  ...row,
  image_path: before?.image_path ?? null,
  ...('image_taken_at' in row ? { image_taken_at: before?.image_taken_at ?? null } : {}),
});

/**
 * Nimmt den letzten Import zurück: entfernt nur, was seitdem niemand geändert hat und was nichts anderes benutzt. Alles
 * andere bleibt stehen, auch von Vorhandenem wird nichts angefasst.
 */
export async function undoImport(db: HomebaseDB, tables: readonly SyncTableConfig[], now = new Date()): Promise<UndoResult> {
  return inOneGo(db, tables, async () => {
    const receipt = await lastImport(db);
    if (!receipt) throw new AppError('import.error.changed');
    const current = await loadCurrent(db, tables, receipt.householdId);
    const keyOf = (table: string, id: string) => `${table}:${id}`;
    const candidates = new Map<string, { table: string; row: SyncRow; before?: SyncRow; photos?: string[] }>();
    let kept = 0;
    // Einzelne Tage einer Serie zählen nicht als eigener Eintrag, wie beim Hinzufügen
    const counts = new Set(tables.filter((cfg) => !cfg.partOf).map((cfg) => cfg.name));
    const keep = (table: string) => {
      if (counts.has(table)) kept++;
    };
    for (const entry of receipt.rows) {
      const row = current.get(entry.table)?.get(entry.id);
      if (!row || row.deleted_at) continue;
      if (compareTs(row.updated_at, entry.updated_at) !== 0) keep(entry.table);
      else candidates.set(keyOf(entry.table, entry.id), { table: entry.table, row, before: entry.before, photos: entry.photos });
    }
    // Wer benutzt was? So lange streichen, bis nichts mehr übrig ist, worauf etwas Bleibendes zeigt
    for (let changed = true; changed; ) {
      changed = false;
      for (const cfg of householdTables(tables)) {
        for (const row of current.get(cfg.name)?.values() ?? []) {
          if (row.deleted_at) continue;
          const stays = !candidates.has(keyOf(cfg.name, row.id));
          for (const [column, parentTable] of Object.entries(cfg.references ?? {})) {
            const parent = keyOf(parentTable, String(row[column]));
            // Wiederhergestelltes: Was schon vor dem Import darauf zeigte, zeigte auf Gelöschtes und darf das wieder
            const asBefore = candidates.get(parent)?.before && compareTs(row.updated_at, receipt.at) < 0;
            if (stays && !asBefore && candidates.delete(parent)) {
              keep(parentTable);
              changed = true;
            }
            // Bleibt ein geänderter Termin, bleiben auch seine einzeln geänderten Tage
            if (!stays && column === cfg.partOf && !candidates.has(parent) && candidates.delete(keyOf(cfg.name, row.id))) {
              keep(cfg.name);
              changed = true;
            }
          }
        }
      }
    }
    const removed = [...candidates.values()].map(({ table, row, before, photos }) => {
      const gone = before ? { ...row, ...before, server_updated_at: row.server_updated_at } : { ...row, deleted_at: now.toISOString() };
      const next = photos?.includes(String(row.image_path)) ? withoutPhoto(gone, before) : gone;
      return { table, before: row, row: { ...next, updated_at: nextUpdatedAt(row.updated_at, now) } };
    });
    // Ergänzte Fotos: nur, wenn der Eintrag seitdem gleich geblieben ist
    const filled = (receipt.filled ?? []).flatMap(({ table, id, updated_at, path }) => {
      const row = current.get(table)?.get(id);
      if (!row || row.deleted_at || row.image_path !== path || compareTs(row.updated_at, updated_at) !== 0) return [];
      return [{ table, before: row, row: { ...withoutPhoto(row), updated_at: nextUpdatedAt(row.updated_at, now) }, path }];
    });
    await addRows(db, receipt.householdId, [], [...removed, ...filled]);
    for (const path of [...[...candidates.values()].flatMap((c) => c.photos ?? []), ...filled.map((f) => f.path)]) await scheduleFileDelete(db, path, now.getTime());
    await db._meta.delete(RECEIPT);
    return { removed: removed.filter((r) => counts.has(r.table)).length, kept, photosRemoved: filled.length, photosKept: (receipt.filled?.length ?? 0) - filled.length };
  });
}
