import { itemId as fixedItemId } from '@/shared/catalog/ids';
import { cleanName, nameKey } from '@/shared/catalog/names';
import { rememberItem, resolveMergedItem, type HouseholdContext } from '@/shared/catalog/repository';
import type { ItemRow } from '@/shared/catalog/tables';
import type { HomebaseDB } from '@/shared/db/database';
import { createRow, restoreRow, softDeleteRow, updateRow } from '@/shared/db/repository';
import { AppError } from '@/shared/errors/errors';
import { t } from '@/shared/i18n';
import { topUpLists, undoTopUpLists, type ListTopUpResult } from '@/modules/shopping/api';
import { amountText, inLargeUnit } from './amounts';
import { activeMeals, loadKitchen, viewRecipe, type ItemCheck, type Kitchen } from './kitchen';
import type { IngredientRow, MealRow, RecipeRow } from './tables';

// ------------------------------------------------------------------------------------------------ Rezept speichern

export type IngredientInput = {
  /** null = neu */
  id: string | null;
  name: string;
  quantity: number | null;
  unit: string | null;
  note: string | null;
  section: string | null;
};
export type RecipeInput = Pick<RecipeRow, 'title' | 'servings' | 'minutes' | 'instructions' | 'source_url' | 'tags'> & { ingredients: IngredientInput[] };

const TABLES = ['recipes', 'recipe_ingredients', 'meal_plan_entries', 'items', 'categories', 'stores', 'household_members'];
/** Beim Eintragen auf die Liste zusätzlich */
const SHOP_TABLES = [...TABLES, 'pantry_stock', 'shopping_lists', 'shopping_list_entries', 'shopping_priorities'];

function inTransaction<T>(db: HomebaseDB, tables: readonly string[], task: () => Promise<T>): Promise<T> {
  return db.transaction('rw', [db._outbox, ...tables.map((name) => db.rows(name))], task);
}

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
/** Nur was sich wirklich geändert hat */
function changes(before: Record<string, unknown>, after: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(after).filter(([key, value]) => !same(before[key], value)));
}

/**
 * Bekannter Artikel zu einem Namen. Ein vorhandener bleibt, wie er ist; ein vergessener kommt zurück, ein neuer entsteht. Neue
 * Artikel gibt es deshalb erst mit dem Speichern des Rezepts.
 */
async function itemFor(db: HomebaseDB, ctx: HouseholdContext, name: string, now: Date): Promise<string> {
  const known = (await db.rows('items').get(fixedItemId(ctx.householdId, nameKey(name)))) as ItemRow | undefined;
  if (known && !known.deleted_at) return known.id;
  return (await rememberItem(db, ctx, { name }, now)).id;
}

/** Stehen die vorhandenen Zutaten noch in derselben Reihenfolge und Neues nur dahinter? */
function sameOrder(base: readonly IngredientInput[], next: readonly IngredientInput[]): boolean {
  const known = next.filter((i) => i.id);
  if (next.slice(0, known.length).some((i) => !i.id)) return false;
  const left = base.filter((b) => known.some((k) => k.id === b.id));
  return left.length === known.length && left.every((b, index) => b.id === known[index]!.id);
}

/**
 * Neu anlegen (`base` null) oder ändern. Geschrieben wird nur, was hier geändert wurde (`base` = Stand beim Öffnen): Was in der
 * Zwischenzeit jemand anders am selben Rezept geändert oder ergänzt hat, bleibt. Gibt es die ID eines neuen Rezepts schon (zweiter
 * Tab, alte Adresse, auch gelöscht), bekommt das neue eine eigene: Neues überschreibt nie Vorhandenes.
 * Rückgabe: die ID des Rezepts und die der Zutaten in der Reihenfolge der Eingabe (null = nicht mehr da), damit ein zweites
 * Speichern nichts doppelt anlegt.
 */
export async function saveRecipe(db: HomebaseDB, ctx: HouseholdContext, wantedId: string, input: RecipeInput, base: RecipeInput | null, now = new Date()): Promise<{ id: string; ingredientIds: (string | null)[] }> {
  return inTransaction(db, TABLES, async () => {
    const { ingredients, ...fields } = input;
    const found = (await db.rows('recipes').get(wantedId)) as RecipeRow | undefined;
    const id = found && !base ? crypto.randomUUID() : wantedId;
    const before = base ? found : undefined;
    if (before && before.household_id !== ctx.householdId) throw new AppError('error.unknown');
    if (!before) await createRow(db, 'recipes', { id, ...fields, image_path: null }, ctx, now);
    else {
      const patch = changes(base!, fields);
      // Woanders gelöscht, während hier geschrieben wurde: Gespeichertes geht nicht verloren
      if (before.deleted_at) await restoreRow(db, 'recipes', id, now);
      if (Object.keys(patch).length) await updateRow(db, 'recipes', id, patch, now);
    }

    const rows = ((await db.rows('recipe_ingredients').where('recipe_id').equals(id).toArray()) as IngredientRow[]).filter((r) => !r.deleted_at);
    const old = new Map((base?.ingredients ?? []).map((i) => [i.id, i]));
    const keepOrder = base !== null && sameOrder(base.ingredients, ingredients);
    const ids: (string | null)[] = [];
    let last = Math.max(0, ...rows.map((r) => r.sort_order));
    for (const [index, ingredient] of ingredients.entries()) {
      const { id: rowId, name, ...amounts } = ingredient;
      const row = rows.find((r) => r.id === rowId);
      const was = rowId ? old.get(rowId) : undefined;
      const renamed = !was || nameKey(was.name) !== nameKey(name);
      if (!row) {
        // Woanders entfernt und hier nicht angefasst: bleibt entfernt
        if (was && !renamed && !Object.keys(changes(was, amounts)).length) {
          ids.push(null);
          continue;
        }
        const item_id = await itemFor(db, ctx, cleanName(name), now);
        last = keepOrder ? last + 10 : (index + 1) * 10;
        ids.push((await createRow(db, 'recipe_ingredients', { recipe_id: id, item_id, ...amounts, sort_order: last }, ctx, now)).id);
        continue;
      }
      ids.push(row.id);
      const patch: Record<string, unknown> = changes(was ?? row, amounts);
      if (renamed) patch.item_id = await itemFor(db, ctx, cleanName(name), now);
      if (!keepOrder && row.sort_order !== (index + 1) * 10) patch.sort_order = (index + 1) * 10;
      if (Object.keys(patch).length) await updateRow(db, 'recipe_ingredients', row.id, patch, now);
    }
    const left = new Set(ingredients.map((i) => i.id));
    for (const row of rows) if (old.has(row.id) && !left.has(row.id)) await softDeleteRow(db, 'recipe_ingredients', row.id, now);
    return { id, ingredientIds: ids };
  });
}

/** Zutaten und Vorgemerktes hängen am Rezept und kommen mit ihm zurück: Gelöscht wird nur das Rezept selbst */
export const deleteRecipe = (db: HomebaseDB, id: string, now = new Date()) => softDeleteRow(db, 'recipes', id, now);
export const restoreRecipe = (db: HomebaseDB, id: string, now = new Date()) => restoreRow(db, 'recipes', id, now);

// ------------------------------------------------------------------------------------------------ Vormerken und einkaufen

export type ShopResult = {
  /** so viele Zutaten hat der Tipp auf die Liste gebracht oder dort erhöht */
  count: number;
  added: ListTopUpResult[];
  meal: { id: string; before: Pick<MealRow, 'servings' | 'listed_at'> | null };
};

/** In der Notiz kurz, und ohne das Zeichen, das dort Teile trennt */
const noteTitle = (title: string) => {
  const plain = [...title.replace(/\s*·\s*/g, ' ')];
  return plain.length > 50 ? `${plain.slice(0, 49).join('')}…` : plain.join('');
};

/** Fehlende Menge für die Liste; lässt sie sich nicht ausrechnen (zwei Arten von Mengen), steht der Bedarf in der Notiz */
export function listAmount(check: ItemCheck, title: string) {
  const { missing } = check.result;
  const texts = missing ? [amountText(missing)] : check.measured.map(amountText);
  return {
    amount: missing ? inLargeUnit(missing) : null,
    note: texts.length ? { owner: t('recipes.list.note', { title: noteTitle(title) }), text: texts.join(' + ') } : null,
  };
}

/**
 * Der Knopf am Rezept: gewählte Zutaten auf die Liste, Gericht vormerken. Gerechnet wird noch einmal mit dem Stand in diesem
 * Moment: Zweimal getippt oder inzwischen von jemand anderem eingetragen, kommt nichts doppelt dazu.
 */
export async function shopRecipe(
  db: HomebaseDB,
  ctx: HouseholdContext,
  input: { recipeId: string; servings: number; listId: string | null; picks: ReadonlySet<string> },
  today: string,
  now = new Date(),
): Promise<ShopResult> {
  return inTransaction(db, SHOP_TABLES, async () => {
    const kitchen = await loadKitchen(db, ctx.householdId);
    const recipe = kitchen.recipes.find((r) => r.id === input.recipeId);
    if (!recipe) throw new AppError('recipes.error.gone');
    const wanted = viewRecipe(kitchen, recipe, input.servings, today).checks.filter(
      // Artikel auf diesem Gerät (noch) nicht bekannt: lieber auslassen als „…“ auf die Liste schreiben
      (c) => kitchen.items.has(c.itemId) && input.picks.has(c.itemId) && (c.result.state === 'need' || c.result.state === 'ask'),
    );
    const added = await topUpLists(
      db,
      ctx,
      wanted.map((c) => ({ itemId: c.itemId, name: c.name, ...listAmount(c, recipe.title) })),
      input.listId,
      now,
    );
    const known = mealOf(kitchen, recipe.id, today);
    const listed = added.length ? { listed_at: now.toISOString() } : {};
    if (known) {
      await updateRow(db, 'meal_plan_entries', known.id, { servings: input.servings, ...listed }, now);
      return { count: added.length, added, meal: { id: known.id, before: { servings: known.servings, listed_at: known.listed_at } } };
    }
    const meal = await createRow(
      db,
      'meal_plan_entries',
      { recipe_id: recipe.id, title: null, servings: input.servings, planned_on: null, slot: null, listed_at: null, cooked_at: null, ...listed },
      ctx,
      now,
    );
    return { count: added.length, added, meal: { id: meal.id, before: null } };
  });
}

export async function undoShopRecipe(db: HomebaseDB, result: ShopResult, now = new Date()) {
  await inTransaction(db, SHOP_TABLES, async () => {
    await undoTopUpLists(db, result.added, now);
    const { id, before } = result.meal;
    if (before) await updateRow(db, 'meal_plan_entries', id, before, now);
    else await softDeleteRow(db, 'meal_plan_entries', id, now);
  });
}

/** Vormerkung dieses Rezepts. Haben zwei Geräte es offline vorgemerkt, gilt für alle dieselbe: die älteste. */
export function mealOf(kitchen: Kitchen, recipeId: string, today: string): MealRow | null {
  return activeMeals(kitchen, today).find((m) => m.recipe_id === recipeId) ?? null;
}

/** „Gekocht“ oder „Nicht mehr vorgemerkt“, auch für doppelte Vormerkungen. Rückgabe: die IDs für „Rückgängig“ */
export async function endMeal(db: HomebaseDB, ctx: HouseholdContext, recipeId: string, how: 'cooked' | 'removed', today: string, now = new Date()): Promise<string[]> {
  return inTransaction(db, SHOP_TABLES, async () => {
    const meals = activeMeals(await loadKitchen(db, ctx.householdId), today).filter((m) => m.recipe_id === recipeId);
    const stamp = now.toISOString();
    for (const m of meals) await updateRow(db, 'meal_plan_entries', m.id, how === 'cooked' ? { cooked_at: stamp } : { deleted_at: stamp }, now);
    return meals.map((m) => m.id);
  });
}

export async function undoEndMeal(db: HomebaseDB, ids: readonly string[], now = new Date()) {
  for (const id of ids) await updateRow(db, 'meal_plan_entries', id, { cooked_at: null, deleted_at: null }, now);
}

// ------------------------------------------------------------------------------------------------ Umbenennen

/** Zutaten auf den gültigen Artikel umhängen, sobald dieses Gerät einen Umzug kennt (wie die Posten im Vorrat). Idempotent. */
export async function repairMergedIngredients(db: HomebaseDB, householdId: string, now = new Date()): Promise<number> {
  return inTransaction(db, TABLES, async () => {
    const items = (await db.rows('items').where('household_id').equals(householdId).toArray()) as ItemRow[];
    const byId = new Map(items.map((i) => [i.id, i]));
    const rows = (await db.rows('recipe_ingredients').where('household_id').equals(householdId).toArray()) as IngredientRow[];
    let changed = 0;
    for (const row of rows) {
      if (row.deleted_at) continue;
      const target = resolveMergedItem(row.item_id, byId);
      if (target === row.item_id || !byId.has(target)) continue;
      await updateRow(db, 'recipe_ingredients', row.id, { item_id: target }, now);
      changed++;
    }
    return changed;
  });
}
