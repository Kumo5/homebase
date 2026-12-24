import type { HomebaseDB } from '@/shared/db/database';
import { addRows, nextUpdatedAt } from '@/shared/db/repository';
import { AppError } from '@/shared/errors/errors';
import { compareTs } from '@/shared/sync/time';
import type { SyncRow, SyncTableConfig } from '@/shared/sync/types';
import type { ImportFile } from './file';
import { buildRows, isChoice, loadCurrent, planImport, type ImportPlan, type Target } from './plan';
import type { ImportRules } from './types';

/** Merkzettel des letzten Imports auf diesem Gerät, für „Import zurücknehmen“ */
export type ImportReceipt = {
  at: string;
  householdId: string;
  count: number;
  rows: { table: string; id: string; updated_at: string; before?: SyncRow }[];
};
export const RECEIPT = 'import:last';

export const lastImport = async (db: HomebaseDB): Promise<ImportReceipt | null> =>
  ((await db._meta.get(RECEIPT))?.value as ImportReceipt | undefined) ?? null;

type Setup = { db: HomebaseDB; tables: readonly SyncTableConfig[]; rules: ImportRules; target: Target };

const householdTables = (tables: readonly SyncTableConfig[]) => tables.filter((cfg) => cfg.scope === 'household' || cfg.name === 'household_members');
/** Alles in einer Transaktion: Entweder kommt alles an oder nichts, und niemand ändert dazwischen etwas */
const inOneGo = <T>(db: HomebaseDB, tables: readonly SyncTableConfig[], run: () => Promise<T>) =>
  db.transaction('rw', [...householdTables(tables).map((cfg) => db.rows(cfg.name)), db._outbox, db._meta], run);

export async function previewImport({ db, tables, rules, target }: Setup, file: ImportFile, now = new Date()): Promise<ImportPlan> {
  return planImport(file, tables, rules, await loadCurrent(db, tables, target.householdId), target, now);
}

/**
 * Speichert die Auswahl. Vorher wird mit dem Stand von genau jetzt neu gerechnet: Hat sich seit der Vorschau etwas
 * geändert, das die Auswahl betrifft, wird nichts gespeichert (`import.error.changed`).
 */
export async function applyImport(setup: Setup, file: ImportFile, preview: ImportPlan, selection: ReadonlySet<string>, now = new Date()): Promise<ImportReceipt> {
  const { db, tables, rules, target } = setup;
  const expected = buildRows(preview, tables, rules, selection, target, now);
  return inOneGo(db, tables, async () => {
    const plan = await previewImport(setup, file, now);
    for (const key of selection) {
      const [before, after] = [preview.units.get(key), plan.units.get(key)];
      if (!before || !after || !isChoice(after) || before.state !== after.state || before.targetId !== after.targetId) throw new AppError('import.error.changed');
    }
    const result = buildRows(plan, tables, rules, selection, target, now);
    if (result.count !== expected.count || !result.count) throw new AppError('import.error.changed');

    const revived = result.revived.map(({ table, before, row }) => ({ table, before, row: { ...row, updated_at: nextUpdatedAt(before.updated_at, now) } }));
    // Letzte Prüfung der fertigen Zeilen: Was der Server ablehnte, hinge für immer in der Warteschlange
    const schemas = new Map(tables.map((cfg) => [cfg.name, cfg.schema]));
    const ready = [...result.added.flatMap(({ table, rows }) => rows.map((row) => ({ table, row }))), ...revived];
    if (ready.some(({ table, row }) => !schemas.get(table)!.safeParse({ ...row, server_updated_at: row.server_updated_at ?? row.updated_at }).success)) {
      throw new AppError('import.error.row');
    }
    await addRows(db, target.householdId, result.added, revived);
    const receipt: ImportReceipt = {
      at: now.toISOString(),
      householdId: target.householdId,
      count: result.count,
      rows: [
        // Vorlagen bleiben stehen: Der Bereich legte sie beim nächsten Öffnen ohnehin wieder an
        ...result.added.flatMap(({ table, rows }) => rows.filter((r) => r.updated_at === now.toISOString()).map((r) => ({ table, id: r.id, updated_at: r.updated_at }))),
        ...revived.map(({ table, before, row }) => ({ table, id: row.id, updated_at: row.updated_at, before })),
      ],
    };
    await db._meta.put({ key: RECEIPT, value: receipt });
    return receipt;
  });
}

export type UndoResult = { removed: number; kept: number };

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
    const candidates = new Map<string, { table: string; row: SyncRow; before?: SyncRow }>();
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
      else candidates.set(keyOf(entry.table, entry.id), { table: entry.table, row, before: entry.before });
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
    const removed = [...candidates.values()].map(({ table, row, before }) => ({
      table,
      before: row,
      row: { ...(before ? { ...row, ...before, server_updated_at: row.server_updated_at } : { ...row, deleted_at: now.toISOString() }), updated_at: nextUpdatedAt(row.updated_at, now) },
    }));
    await addRows(db, receipt.householdId, [], removed);
    await db._meta.delete(RECEIPT);
    return { removed: removed.filter((r) => counts.has(r.table)).length, kept };
  });
}
