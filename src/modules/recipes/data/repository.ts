import { itemId as fixedItemId } from '@/shared/catalog/ids';
import { cleanName, nameKey } from '@/shared/catalog/names';
import { rememberItem, resolveMergedItem, type HouseholdContext } from '@/shared/catalog/repository';
import type { ItemRow } from '@/shared/catalog/tables';
import type { HomebaseDB } from '@/shared/db/database';
import { createRow, restoreRow, softDeleteRow, updateRow } from '@/shared/db/repository';
import { AppError } from '@/shared/errors/errors';
import { takeStock, undoTakeStock, type StockTaken } from '@/modules/pantry/api';
import { topUpLists, undoTopUpLists, type ListTopUpResult } from '@/modules/shopping/api';
import { inLargeUnit } from './amounts';
import { planTake } from './cook';
import { activeMeals, dishes, isSettled, loadKitchen, mealOf, viewRecipe, viewWeek, type ItemCheck, type Kitchen, noteOwner, noteText, settledNote } from './kitchen';
import type { IngredientRow, MealRow, RecipeRow, Slot } from './tables';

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
export type RecipeInput = Pick<RecipeRow, 'title' | 'servings' | 'minutes' | 'instructions' | 'source_url' | 'video_url' | 'tags'> & { ingredients: IngredientInput[] };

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

type MealPatch = Partial<Pick<MealRow, 'servings' | 'listed_at' | 'cooked_at' | 'deleted_at' | 'planned_on' | 'slot'>>;
/** Zum Zurücknehmen: was vorher in den Planungen stand (null = neu entstanden) und was danach */
export type MealUndo = { id: string; before: MealPatch | null; after: MealPatch }[];

/** Der Server schreibt Zeitpunkte anders als das Gerät („+00:00“ statt „Z“) */
const sameValue = (a: unknown, b: unknown) => (a ?? null) === (b ?? null) || (typeof a === 'string' && typeof b === 'string' && Date.parse(a) === Date.parse(b));

/** Was inzwischen jemand geändert hat (z. B. auf einen Tag gelegt), bleibt, wie es ist */
export async function undoMeals(db: HomebaseDB, undo: MealUndo, now = new Date()) {
  for (const { id, before, after } of undo) {
    const row = await db.rows('meal_plan_entries').get(id);
    if (!row) continue;
    const same = (key: keyof MealPatch) => !(key in after) || sameValue(row[key], after[key]);
    // Tag und Mahlzeit gehören zusammen: Einzeln zurückgenommen nähme die Datenbank das Gericht nicht an
    const mine = (Object.keys(after) as (keyof MealPatch)[]).filter((key) => (key === 'planned_on' || key === 'slot' ? same('planned_on') && same('slot') : same(key)));
    if (before) {
      if (mine.length) await updateRow(db, 'meal_plan_entries', id, Object.fromEntries(mine.map((key) => [key, before[key]])), now);
    } else if (mine.length === Object.keys(after).length) await softDeleteRow(db, 'meal_plan_entries', id, now);
    // Eingeplant, während das Eintragen zurückgenommen wird: Das Gericht bleibt, sein Einkauf ist wieder offen
    else if (mine.includes('listed_at') && after.listed_at) await updateRow(db, 'meal_plan_entries', id, { listed_at: null }, now);
  }
}

/** Planung ändern und merken, was vorher darin stand */
async function changeMeal(db: HomebaseDB, meal: MealRow, patch: MealPatch, now: Date): Promise<MealUndo[number]> {
  await updateRow(db, 'meal_plan_entries', meal.id, patch, now);
  return { id: meal.id, before: Object.fromEntries(Object.keys(patch).map((key) => [key, meal[key] ?? null])), after: patch };
}

async function newMeal(db: HomebaseDB, ctx: HouseholdContext, values: Partial<MealRow>, now: Date): Promise<MealUndo[number]> {
  const row = await createRow(
    db,
    'meal_plan_entries',
    { recipe_id: null, title: null, servings: null, planned_on: null, slot: null, listed_at: null, cooked_at: null, ...values },
    ctx,
    now,
  );
  const { planned_on = null, slot = null, listed_at = null, cooked_at = null } = values;
  return { id: row.id, before: null, after: { planned_on, slot, listed_at, cooked_at, deleted_at: null } };
}

export type ShopResult = {
  /** so viele Zutaten hat der Tipp auf die Liste gebracht oder dort erhöht */
  count: number;
  added: ListTopUpResult[];
  meals: MealUndo;
};

/** Gewähltes auf die Liste. Lässt sich die Menge nicht ausrechnen (zwei Arten von Mengen), steht der Bedarf je Gericht in der Notiz. */
function putChecks(db: HomebaseDB, ctx: HouseholdContext, kitchen: Kitchen, checks: readonly ItemCheck[], picks: ReadonlySet<string>, listId: string | null, now: Date) {
  // Artikel auf diesem Gerät (noch) nicht bekannt: lieber auslassen als „…“ auf die Liste schreiben
  const wanted = checks.filter((c) => kitchen.items.has(c.itemId) && picks.has(c.itemId) && (c.result.state === 'need' || c.result.state === 'ask'));
  return topUpLists(
    db,
    ctx,
    wanted.map((c) => ({
      itemId: c.itemId,
      name: c.name,
      amount: c.result.missing ? inLargeUnit(c.result.missing) : null,
      notes: c.notes.map((n) => ({ owner: noteOwner(n.title), text: noteText(n.amounts) })),
      settle: (part) => settledNote(c, part),
    })),
    listId,
    now,
  );
}

/**
 * „Fehlendes auf die Liste“ am Rezept: gewählte Zutaten eintragen, die nächste offene Planung gilt danach als eingekauft; ohne
 * Planung wird das Gericht vorgemerkt. Gerechnet wird noch einmal mit dem Stand in diesem Moment: Zweimal getippt oder inzwischen
 * von jemand anderem eingetragen, kommt nichts doppelt dazu.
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
    const known = mealOf(kitchen, recipe.id, today);
    const added = await putChecks(db, ctx, kitchen, viewRecipe(kitchen, recipe, input.servings, today).checks, input.picks, input.listId, now);
    const values = { servings: input.servings, listed_at: now.toISOString() };
    const meal = known ? await changeMeal(db, known, values, now) : await newMeal(db, ctx, { recipe_id: recipe.id, ...values }, now);
    return { count: added.length, added, meals: [meal] };
  });
}

/** „Einkauf für die Woche“: alles Gewählte auf einmal, danach gelten alle offenen Gerichte der Woche als eingekauft */
export async function shopWeek(
  db: HomebaseDB,
  ctx: HouseholdContext,
  input: { monday: string; listId: string | null; picks: ReadonlySet<string> },
  today: string,
  now = new Date(),
): Promise<ShopResult> {
  return inTransaction(db, SHOP_TABLES, async () => {
    const kitchen = await loadKitchen(db, ctx.householdId);
    const week = viewWeek(kitchen, input.monday, today);
    const added = await putChecks(db, ctx, kitchen, week.checks, input.picks, input.listId, now);
    const meals: MealUndo = [];
    for (const dish of week.dishes) if (!isSettled(dish)) meals.push(await changeMeal(db, dish, { listed_at: now.toISOString() }, now));
    return { count: added.length, added, meals };
  });
}

export async function undoShopRecipe(db: HomebaseDB, result: ShopResult, now = new Date()) {
  await inTransaction(db, SHOP_TABLES, async () => {
    await undoTopUpLists(db, result.added, now);
    await undoMeals(db, result.meals, now);
  });
}

// ------------------------------------------------------------------------------------------------ Planen

/** Doppelt offline Vorgemerktes ohne Tag gehört zusammen: Es wird immer gemeinsam verschoben oder beendet */
function twinsOf(kitchen: Kitchen, meal: MealRow, today: string): MealRow[] {
  if (meal.planned_on || meal.cooked_at || !meal.recipe_id) return [];
  return activeMeals(kitchen, today).filter((m) => m.id !== meal.id && !m.planned_on && m.recipe_id === meal.recipe_id);
}

export type MealPlan = { day: string; slot: Slot; servings: number | null };

/** Tag, Mahlzeit und Portionen ändern. Vorgemerktes bleibt eingekauft, mehr Portionen heben das auf, bis der Rest eingetragen ist. */
async function moveMeal(db: HomebaseDB, kitchen: Kitchen, meal: MealRow, plan: MealPlan, today: string, now: Date): Promise<MealUndo> {
  const more = meal.recipe_id !== null && (plan.servings ?? 0) > (meal.servings ?? 0);
  const listed_at = more ? null : isSettled(meal) ? (meal.listed_at ?? now.toISOString()) : null;
  const undo = [await changeMeal(db, meal, { planned_on: plan.day, slot: plan.slot, servings: meal.recipe_id ? plan.servings : null, listed_at }, now)];
  for (const twin of twinsOf(kitchen, meal, today)) undo.push(await changeMeal(db, twin, { deleted_at: now.toISOString() }, now));
  return undo;
}

/** Neues Gericht einplanen. Ist das Rezept schon ohne Tag vorgemerkt, bekommt diese Vormerkung den Tag, es entsteht keine zweite. */
export async function planMeal(db: HomebaseDB, ctx: HouseholdContext, what: { recipeId: string } | { title: string }, plan: MealPlan, today: string, now = new Date()): Promise<MealUndo> {
  return inTransaction(db, SHOP_TABLES, async () => {
    if ('title' in what) return [await newMeal(db, ctx, { title: cleanName(what.title), planned_on: plan.day, slot: plan.slot }, now)];
    const kitchen = await loadKitchen(db, ctx.householdId);
    if (!kitchen.recipes.some((r) => r.id === what.recipeId)) throw new AppError('recipes.error.gone');
    const waiting = dishes(kitchen, today).find((m) => m.recipe.id === what.recipeId && !m.planned_on);
    if (waiting) return moveMeal(db, kitchen, mealIn(kitchen, waiting.id), plan, today, now);
    return [await newMeal(db, ctx, { recipe_id: what.recipeId, servings: plan.servings, planned_on: plan.day, slot: plan.slot }, now)];
  });
}

/** Die gespeicherte Zeile, ohne das angehängte Rezept */
function mealIn(kitchen: Kitchen, id: string): MealRow {
  const meal = kitchen.meals.find((m) => m.id === id);
  if (!meal) throw new AppError('recipes.error.mealGone');
  return meal;
}

export async function changePlan(db: HomebaseDB, ctx: HouseholdContext, mealId: string, plan: MealPlan, today: string, now = new Date()): Promise<MealUndo> {
  return inTransaction(db, SHOP_TABLES, async () => {
    const kitchen = await loadKitchen(db, ctx.householdId);
    return moveMeal(db, kitchen, mealIn(kitchen, mealId), plan, today, now);
  });
}

/** „Entfernen“ gilt nur für diese Planung. Was auf der Liste steht, bleibt. */
export async function removeMeal(db: HomebaseDB, ctx: HouseholdContext, mealId: string, today: string, now = new Date()): Promise<MealUndo> {
  return endMeal(db, ctx, mealId, { deleted_at: now.toISOString() }, today, now);
}

async function endMeal(db: HomebaseDB, ctx: HouseholdContext, mealId: string, patch: MealPatch, today: string, now: Date): Promise<MealUndo> {
  return inTransaction(db, SHOP_TABLES, async () => {
    const kitchen = await loadKitchen(db, ctx.householdId);
    const meal = mealIn(kitchen, mealId);
    const undo: MealUndo = [];
    for (const m of [meal, ...twinsOf(kitchen, meal, today)]) undo.push(await changeMeal(db, m, patch, now));
    return undo;
  });
}

// ------------------------------------------------------------------------------------------------ Kochen

/**
 * „Gekocht“. `mealId` null = nicht geplant: Es wird trotzdem vermerkt, damit ein zweites Mal am selben Tag nachgefragt wird.
 * Rückgabe null: Diese Planung ist inzwischen schon gekocht oder entfernt (zweites Gerät, zweiter Tipp), nichts ist geändert.
 */
export async function cookMeal(db: HomebaseDB, ctx: HouseholdContext, input: { mealId: string } | { mealId: null; recipeId: string; servings: number }, today: string, now = new Date()): Promise<MealUndo | null> {
  return inTransaction(db, SHOP_TABLES, async () => {
    const cooked_at = now.toISOString();
    if (input.mealId === null) return [await newMeal(db, ctx, { recipe_id: input.recipeId, servings: input.servings, cooked_at }, now)];
    const meal = (await db.rows('meal_plan_entries').get(input.mealId)) as MealRow | undefined;
    if (!meal || meal.deleted_at || meal.cooked_at) return null;
    return endMeal(db, ctx, meal.id, { cooked_at }, today, now);
  });
}

/** „Doch nicht gekocht“ */
export const uncookMeal = (db: HomebaseDB, mealId: string, now = new Date()) => updateRow(db, 'meal_plan_entries', mealId, { cooked_at: null }, now);

/** Gewählte Artikel vom Vorrat abziehen, gerechnet mit dem Stand in diesem Moment. Was unter den Mindestbestand fällt, kommt auf die Liste. */
export async function deductStock(
  db: HomebaseDB,
  ctx: HouseholdContext,
  input: { recipeId: string; servings: number; picks: ReadonlySet<string> },
  today: string,
  now = new Date(),
): Promise<StockTaken> {
  return inTransaction(db, [...SHOP_TABLES, 'pantry_minimums', 'storage_locations'], async () => {
    const kitchen = await loadKitchen(db, ctx.householdId);
    const recipe = kitchen.recipes.find((r) => r.id === input.recipeId);
    if (!recipe) throw new AppError('recipes.error.gone');
    const takes = planTake(kitchen, { recipe, servings: input.servings }, today).items.filter((i) => input.picks.has(i.itemId));
    return takeStock(db, ctx, takes.flatMap((i) => i.takes.map((take) => ({ ...take, itemId: i.itemId }))), now);
  });
}

/** Vorrat, Liste und Gericht zurück */
export async function undoCooking(db: HomebaseDB, meals: MealUndo, taken: StockTaken | null, now = new Date()) {
  await inTransaction(db, [...SHOP_TABLES, 'pantry_minimums', 'storage_locations'], async () => {
    if (taken) await undoTakeStock(db, taken, now);
    await undoMeals(db, meals, now);
  });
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
