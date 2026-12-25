import type { HomebaseDB } from '@/shared/db/database';
import { createRow, restoreRow, softDeleteRow, updateRow } from '@/shared/db/repository';
import { AppError } from '@/shared/errors/errors';
import type { Kind, Pot } from './finance';
import { containsIban } from './iban';
import { FINANCE_CATEGORY_MAX, FINANCE_TITLE_MAX, financeWriteSchema, type FinanceRow, type Step } from './tables';

/** Datenzugriff des Finanzplaners. Alles läuft lokal über das Basis-Repository (Outbox → Sync). */
export type FinanceContext = { userId: string; householdId: string };

export type FinanceInput = {
  kind: Kind;
  title: string;
  category: string | null;
  steps: Step[];
  /** gesetzt = einmalig an diesem Tag */
  once_on: string | null;
  ends_on: string | null;
  /** nur bei Fixkosten */
  cancel_by: string | null;
  notes: string | null;
  visibility: Pot;
};

const oneLine = (text: string | null, max: number) =>
  [...(text ?? '').replace(/\s+/g, ' ').trim()].slice(0, max).join('').trim();

export function cleanInput(input: FinanceInput): FinanceInput {
  const title = oneLine(input.title, FINANCE_TITLE_MAX);
  if (!title) throw new AppError('validation.required');
  if ([input.title, input.category, input.notes].some(containsIban)) throw new AppError('finance.error.iban');
  const category = oneLine(input.category, FINANCE_CATEGORY_MAX) || null;
  if (input.kind === 'budget' && !category) throw new AppError('validation.required');
  const once = input.kind === 'budget' ? null : input.once_on || null;
  return {
    kind: input.kind,
    title,
    category,
    steps: input.steps,
    once_on: once,
    ends_on: once ? null : input.ends_on || null,
    cancel_by: input.kind === 'expense' && !once ? input.cancel_by || null : null,
    notes: input.notes?.trim() || null,
    visibility: input.visibility,
  };
}

// household_members gehört dazu, weil putRow dort die Gast-Sperre prüft
const inTransaction = <T>(db: HomebaseDB, work: () => Promise<T>): Promise<T> =>
  db.transaction('rw', [db.rows('finance_entries'), db.rows('household_members'), db._outbox], work);

async function openEntry(db: HomebaseDB, ctx: FinanceContext, id: string): Promise<FinanceRow> {
  const row = (await db.rows('finance_entries').get(id)) as FinanceRow | undefined;
  if (!row || row.deleted_at || row.household_id !== ctx.householdId) throw new AppError('finance.error.gone');
  return row;
}

export async function createEntry(db: HomebaseDB, ctx: FinanceContext, input: FinanceInput, now = new Date()): Promise<FinanceRow> {
  const data = { ...cleanInput(input), moved_to_private: false };
  financeWriteSchema.parse({ ...data, deleted_at: null });
  return (await createRow(db, 'finance_entries', data, ctx, now)) as FinanceRow;
}

export const toInput = (row: FinanceRow): FinanceInput => ({
  kind: row.kind,
  title: row.title,
  category: row.category,
  steps: row.steps,
  once_on: row.once_on,
  ends_on: row.ends_on,
  cancel_by: row.cancel_by,
  notes: row.notes,
  visibility: row.visibility,
});

/** Darf dieses Konto den Eintrag auf „Nur für mich“ stellen? (Die Datenbank prüft dasselbe.) */
export const canMakePrivate = (row: Pick<FinanceRow, 'created_by'>, userId: string): boolean => row.created_by === userId;

/** Der Server gibt die Felder einer Stufe in anderer Reihenfolge zurück */
const stepsKey = (steps: Step[]) => JSON.stringify(steps.map((s) => [s.from, s.cents, s.every, s.due ?? null]));
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Eintrag ändern. `base` = Stand beim Öffnen: Was man nicht angefasst hat, bleibt, wie es inzwischen ist.
 * „Für alle → nur für mich“ ist ein Umzug (docs/SYNC.md 4b): Die gemeinsame Zeile wird gelöscht, alles Neue steht nur in
 * einer privaten Kopie mit neuer ID.
 */
export function updateEntry(
  db: HomebaseDB,
  ctx: FinanceContext,
  id: string,
  input: FinanceInput,
  base: FinanceInput,
  now = new Date(),
): Promise<FinanceRow> {
  return inTransaction(db, async () => {
    const row = await openEntry(db, ctx, id);
    // Als privat geöffnet, inzwischen auf einem anderen eigenen Gerät freigegeben: nichts Privates bei allen speichern
    if (base.visibility === 'private' && input.visibility === 'private' && row.visibility === 'household') {
      throw new AppError('finance.error.shared');
    }
    const current = toInput(row);
    const wanted = cleanInput(input);
    const before = cleanInput(base);
    const keys = Object.keys(wanted) as (keyof FinanceInput)[];
    const patch = Object.fromEntries(
      keys.filter((key) => !same(wanted[key], before[key]) && !same(wanted[key], current[key])).map((key) => [key, wanted[key]]),
    ) as Partial<FinanceInput>;
    if ([before, current].some((s) => stepsKey(s.steps) === stepsKey(wanted.steps))) delete patch.steps;
    // Beträge hat inzwischen jemand anderes geändert: nicht still überschreiben
    else if (stepsKey(current.steps) !== stepsKey(before.steps)) throw new AppError('finance.error.changed');
    if (!Object.keys(patch).length) return row;
    const next = { ...current, ...patch };

    if (row.visibility === 'household' && next.visibility === 'private') {
      if (!canMakePrivate(row, ctx.userId)) throw new AppError('finance.error.notCreator');
      await updateRow(db, 'finance_entries', id, { deleted_at: now.toISOString(), moved_to_private: true }, now);
      return createEntry(db, ctx, next, now);
    }
    financeWriteSchema.parse({ ...row, ...patch });
    return (await updateRow(db, 'finance_entries', id, patch, now)) as FinanceRow;
  });
}

export function deleteEntry(db: HomebaseDB, ctx: FinanceContext, id: string, now = new Date()) {
  return inTransaction(db, async () => {
    await openEntry(db, ctx, id);
    return softDeleteRow(db, 'finance_entries', id, now);
  });
}

/** „Rückgängig“ nach dem Löschen. Ein privat gestellter Eintrag kommt nie zurück. */
export function restoreEntry(db: HomebaseDB, id: string, now = new Date()) {
  return inTransaction(db, async () => {
    const row = (await db.rows('finance_entries').get(id)) as FinanceRow | undefined;
    if (!row || row.moved_to_private) return undefined;
    return restoreRow(db, 'finance_entries', id, now);
  });
}
