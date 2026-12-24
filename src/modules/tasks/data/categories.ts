import { v5 } from 'uuid';
import { capitalizeFirst, cleanName } from '@/shared/catalog/names';
import { byPlaceThenName, reorderWithSlots, SORT_STEP } from '@/shared/catalog/order';
import type { HomebaseDB } from '@/shared/db/database';
import { createRow, putRow, restoreRow, softDeleteRow, updateRow } from '@/shared/db/repository';
import { AppError } from '@/shared/errors/errors';
import { HOMEBASE_ID_NAMESPACE } from '@/shared/household/ids';
import { t, type TextKey } from '@/shared/i18n';
import { BOOTSTRAP_UPDATED_AT } from '@/shared/sync/time';
import type { SyncRow } from '@/shared/sync/types';
import type { ColorName } from '@/shared/ui/colors';
import type { TaskContext } from './repository';
import { CATEGORY_NAME_MAX, type CategoryRow } from './tables';

/**
 * Kategorien der Aufgaben (0017). Ein System für beides: Kategorien wie „Finanzen“ und Bereiche des Putzplans wie „Bad“
 * (`cleaning_area`). Sie gehören dem Haushalt, alle sehen ihre Namen.
 * Löschen schreibt an den Aufgaben nichts um: Zeigt eine Aufgabe auf eine gelöschte Kategorie, gilt sie als „ohne
 * Kategorie“. „Rückgängig“ stellt deshalb alles wieder her.
 */
type Preset = { key: string; icon: string; color: ColorName; cleaning: boolean };

export const CATEGORY_PRESETS: readonly Preset[] = [
  { key: 'haushalt', icon: 'house', color: 'gruen', cleaning: false },
  { key: 'ausbildung', icon: 'graduation-cap', color: 'blau', cleaning: false },
  { key: 'freizeit', icon: 'palette', color: 'lila', cleaning: false },
  { key: 'finanzen', icon: 'wallet', color: 'gelb', cleaning: false },
  { key: 'kueche', icon: 'cooking-pot', color: 'orange', cleaning: true },
  { key: 'bad', icon: 'bath', color: 'blau', cleaning: true },
  { key: 'wohnzimmer', icon: 'sofa', color: 'gruen', cleaning: true },
  { key: 'schlafzimmer', icon: 'bed', color: 'lila', cleaning: true },
  { key: 'flur', icon: 'door-open', color: 'gelb', cleaning: true },
  { key: 'draussen', icon: 'trees', color: 'gruen', cleaning: true },
];

export function presetCategoryId(householdId: string, key: string): string {
  return v5(`${householdId.toLowerCase()}:task-category:${key}`, HOMEBASE_ID_NAMESPACE);
}

async function householdCategories(db: HomebaseDB, householdId: string): Promise<CategoryRow[]> {
  return (await db.rows('task_categories').where('household_id').equals(householdId).toArray()) as CategoryRow[];
}

/**
 * Vorlagen anlegen, falls der Haushalt noch nie Kategorien hatte (auch keine gelöschten). Feste IDs + sehr alte
 * Änderungszeit: zwei Geräte erzeugen identische Zeilen, echte Änderungen gewinnen.
 */
export async function ensureCategoryPresets(db: HomebaseDB, ctx: TaskContext, now = new Date()): Promise<boolean> {
  if ((await householdCategories(db, ctx.householdId)).length) return false;
  for (const row of categoryPresetRows(ctx, now)) await putRow(db, 'task_categories', row);
  return true;
}

/** Die Vorlagen als fertige Zeilen (auch für den Import in einen noch leeren Haushalt) */
export function categoryPresetRows(ctx: TaskContext, now: Date): SyncRow[] {
  return CATEGORY_PRESETS.map((preset, index) => ({
    id: presetCategoryId(ctx.householdId, preset.key),
    household_id: ctx.householdId,
    name: t(`tasks.category.preset.${preset.key}` as TextKey),
    sort_order: (index + 1) * SORT_STEP,
    icon: preset.icon,
    color: preset.color,
    cleaning_area: preset.cleaning,
    created_by: ctx.userId,
    created_at: now.toISOString(),
    updated_at: BOOTSTRAP_UPDATED_AT,
    deleted_at: null,
  }));
}

/** Nicht gelöschte Kategorien in ihrer Reihenfolge */
export function activeCategories(rows: readonly CategoryRow[]): CategoryRow[] {
  return rows.filter((c) => !c.deleted_at).sort(byPlaceThenName);
}

export type CategoryInput = { name: string; icon: string | null; color: ColorName; cleaning_area: boolean };

function clean(input: CategoryInput): CategoryInput {
  const name = [...capitalizeFirst(cleanName(input.name))].slice(0, CATEGORY_NAME_MAX).join('').trim();
  if (!name) throw new AppError('validation.required');
  return { name, icon: input.icon, color: input.color, cleaning_area: input.cleaning_area };
}

export async function createCategory(db: HomebaseDB, ctx: TaskContext, input: CategoryInput, now = new Date()): Promise<CategoryRow> {
  const last = activeCategories(await householdCategories(db, ctx.householdId)).at(-1)?.sort_order ?? 0;
  return (await createRow(db, 'task_categories', { ...clean(input), sort_order: last + SORT_STEP }, ctx, now)) as CategoryRow;
}

export function updateCategory(db: HomebaseDB, id: string, input: CategoryInput, now = new Date()) {
  return updateRow(db, 'task_categories', id, clean(input), now);
}

export function deleteCategory(db: HomebaseDB, id: string, now = new Date()) {
  return softDeleteRow(db, 'task_categories', id, now);
}

export function restoreCategory(db: HomebaseDB, id: string, now = new Date()) {
  return restoreRow(db, 'task_categories', id, now);
}

export async function reorderCategories(db: HomebaseDB, householdId: string, shownNewOrder: readonly string[], now = new Date()) {
  const all = activeCategories(await householdCategories(db, householdId));
  const byId = new Map(all.map((c) => [c.id, c]));
  const ordered = reorderWithSlots(
    all.map((c) => c.id),
    shownNewOrder,
  );
  for (const [index, id] of ordered.entries()) {
    const place = (index + 1) * SORT_STEP;
    const row = byId.get(id);
    if (row && row.sort_order !== place) await updateRow(db, 'task_categories', id, { sort_order: place }, now);
  }
}
