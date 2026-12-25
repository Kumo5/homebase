import { resolveMergedItem } from '@/shared/catalog/repository';
import type { ItemRow } from '@/shared/catalog/tables';
import type { HomebaseDB } from '@/shared/db/database';
import { daysBetween, localToday } from '@/shared/lib/days';
import { isExpired, readStock, type StockRow } from '@/modules/pantry/api';
import { readShopping, type ShoppingEntryRow, type ShoppingListRow } from '@/modules/shopping/api';
import { check, isLoose, scale, summarize, type Amount, type CheckResult } from './amounts';
import type { IngredientRow, MealRow, RecipeRow } from './tables';

/** Alles, was der Abgleich braucht, aus einem Haushalt. Rechnen geschieht ohne Datenbank, damit Anzeige und Eintragen dasselbe tun. */
export type Kitchen = {
  householdId: string;
  recipes: RecipeRow[];
  ingredients: Map<string, IngredientRow[]>;
  meals: MealRow[];
  items: Map<string, ItemRow>;
  stock: StockRow[];
  lists: ShoppingListRow[];
  entries: ShoppingEntryRow[];
};

/** Vorgemerktes ohne Tag zählt höchstens so lange (ab der letzten Änderung) */
export const MEAL_DAYS = 14;

export async function loadKitchen(db: HomebaseDB, householdId: string): Promise<Kitchen> {
  const rows = <T>(table: string) => db.rows(table).where('household_id').equals(householdId).toArray() as unknown as Promise<T[]>;
  const [recipes, ingredients, meals, items, stock, shopping] = await Promise.all([
    rows<RecipeRow>('recipes'),
    rows<IngredientRow>('recipe_ingredients'),
    rows<MealRow>('meal_plan_entries'),
    rows<ItemRow>('items'),
    readStock(db, householdId),
    readShopping(db, householdId),
  ]);
  const byRecipe = new Map<string, IngredientRow[]>();
  for (const row of ingredients) {
    if (row.deleted_at) continue;
    const list = byRecipe.get(row.recipe_id);
    if (list) list.push(row);
    else byRecipe.set(row.recipe_id, [row]);
  }
  for (const list of byRecipe.values()) list.sort((a, b) => a.sort_order - b.sort_order || a.created_at.localeCompare(b.created_at) || (a.id < b.id ? -1 : 1));
  return {
    householdId,
    recipes: recipes.filter((r) => !r.deleted_at).sort((a, b) => a.title.localeCompare(b.title, 'de') || (a.id < b.id ? -1 : 1)),
    ingredients: byRecipe,
    meals: meals.filter((m) => !m.deleted_at),
    items: new Map(items.map((i) => [i.id, i])),
    stock,
    ...shopping,
  };
}

/** Vorgemerkte Gerichte, die noch zählen: nicht gekocht, Rezept vorhanden, Tag nicht vorbei bzw. ohne Tag höchstens 14 Tage alt */
export function activeMeals(kitchen: Pick<Kitchen, 'meals' | 'recipes'>, today: string): (MealRow & { recipe: RecipeRow })[] {
  const recipes = new Map(kitchen.recipes.map((r) => [r.id, r]));
  return kitchen.meals
    .flatMap((meal) => {
      const recipe = meal.recipe_id ? recipes.get(meal.recipe_id) : undefined;
      if (!recipe || meal.cooked_at) return [];
      const counts = meal.planned_on ? meal.planned_on >= today : daysBetween(localToday(new Date(meal.updated_at)), today) <= MEAL_DAYS;
      return counts ? [{ ...meal, recipe }] : [];
    })
    .sort((a, b) => a.created_at.localeCompare(b.created_at) || (a.id < b.id ? -1 : 1));
}

export type ItemCheck = {
  itemId: string;
  name: string;
  /** Bedarf für die gewählten Portionen, alle Stellen im Rezept zusammen */
  need: Amount[];
  /** Mengen, die sich rechnen lassen (für die Notiz und „Bitte prüfen“) */
  measured: Amount[];
  stock: Amount[];
  expired: Amount[];
  listed: Amount[];
  others: { title: string; amounts: Amount[] }[];
  result: CheckResult;
};

export type RecipeView = {
  /** Zutaten in ihrer Reihenfolge, Mengen für die gewählten Portionen */
  rows: { row: IngredientRow; amount: Amount; check: ItemCheck }[];
  /** je Artikel einmal */
  checks: ItemCheck[];
};

export function viewRecipe(kitchen: Kitchen, recipe: RecipeRow, servings: number, today: string): RecipeView {
  const resolve = (id: string) => resolveMergedItem(id, kitchen.items);
  const own = kitchen.ingredients.get(recipe.id) ?? [];
  // Das eigene Gericht zählt nie bei den anderen mit
  // Haben zwei Geräte offline dasselbe Gericht ohne Tag vorgemerkt, zählt es einmal (wie mealOf: das älteste)
  const undated = new Set<string>();
  const meals = activeMeals(kitchen, today).filter((m) => {
    if (m.recipe_id === recipe.id) return false;
    if (m.planned_on) return true;
    const first = !undated.has(m.recipe.id);
    undated.add(m.recipe.id);
    return first;
  });
  const of = <T extends { item_id: string }>(rows: readonly T[], itemId: string) => rows.filter((r) => resolve(r.item_id) === itemId);

  const checks = new Map<string, ItemCheck>();
  for (const { item_id } of own) {
    const itemId = resolve(item_id);
    if (checks.has(itemId)) continue;
    const item = kitchen.items.get(itemId);
    const amounts = of(own, itemId).map((i) => scale(pick(i), servings, recipe.servings));
    const others = meals.flatMap((m) => {
      const needed = of(kitchen.ingredients.get(m.recipe.id) ?? [], itemId).map((i) => scale(pick(i), m.servings ?? m.recipe.servings, m.recipe.servings));
      const measured = needed.filter((a) => !isLoose(a));
      return measured.length ? [{ title: m.recipe.title, amounts: measured }] : [];
    });
    const posts = of(kitchen.stock, itemId);
    const stock = posts.filter((s) => !isExpired(s, today)).map(pick);
    const listed = of(kitchen.entries, itemId).map(pick);
    checks.set(itemId, {
      itemId,
      name: item?.name ?? '…',
      need: summarize(amounts),
      measured: summarize(amounts.filter((a) => !isLoose(a))),
      stock,
      expired: posts.filter((s) => isExpired(s, today)).map(pick),
      listed,
      others: others.map((o) => ({ ...o, amounts: summarize(o.amounts) })),
      result: check({ own: amounts, others: others.flatMap((o) => o.amounts), stock, listed, staple: item?.is_staple === true }),
    });
  }
  return {
    rows: own.map((row) => ({ row, amount: scale(pick(row), servings, recipe.servings), check: checks.get(resolve(row.item_id))! })),
    checks: [...checks.values()],
  };
}

const pick = ({ quantity, unit }: Amount): Amount => ({ quantity, unit });
