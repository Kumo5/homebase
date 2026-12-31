import { resolveMergedItem } from '@/shared/catalog/repository';
import type { ItemRow } from '@/shared/catalog/tables';
import { unitBase, unitFromLabel, type UnitDimension } from '@/shared/catalog/units';
import type { HomebaseDB } from '@/shared/db/database';
import { t } from '@/shared/i18n';
import { addDays, daysBetween, localToday } from '@/shared/lib/days';
import { isExpired, readStock, type StockRow } from '@/modules/pantry/api';
import { NOTE_SEPARATOR, readShopping, type ShoppingEntryRow, type ShoppingListRow } from '@/modules/shopping/api';
import { amountText, check, isLoose, scale, summarize, type Amount, type CheckResult } from './amounts';
import { SLOTS, type IngredientRow, type MealRow, type RecipeRow } from './tables';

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

export type Dish = MealRow & { recipe: RecipeRow };

/** Vorgemerkte Gerichte, die noch zählen: nicht gekocht, Rezept vorhanden, Tag nicht vorbei bzw. ohne Tag höchstens 14 Tage alt */
export function activeMeals(kitchen: Pick<Kitchen, 'meals' | 'recipes'>, today: string): Dish[] {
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

/** Dasselbe, aber doppelt offline Vorgemerktes ohne Tag nur einmal (das älteste). Geplantes mit Tag zählt jedes Mal einzeln. */
export function dishes(kitchen: Pick<Kitchen, 'meals' | 'recipes'>, today: string): Dish[] {
  const undated = new Set<string>();
  return activeMeals(kitchen, today).filter((m) => {
    if (m.planned_on) return true;
    if (undated.has(m.recipe.id)) return false;
    undated.add(m.recipe.id);
    return true;
  });
}

/**
 * Einkauf erledigt? Nur dann beansprucht ein Gericht etwas von Vorrat und Listen, sonst stünden nach dem Eintragen dieselben 500 g
 * gleich noch einmal als fehlend da. Vorgemerktes ohne Tag entsteht erst mit dem Einkauf und gilt immer als erledigt.
 */
export const isSettled = (meal: Pick<MealRow, 'planned_on' | 'listed_at'>): boolean => meal.planned_on === null || meal.listed_at !== null;

/** Ein Rezept mit den Portionen, für die gerechnet wird */
export type Portion = { recipe: RecipeRow; servings: number };
export const portionOf = (dish: Dish): Portion => ({ recipe: dish.recipe, servings: dish.servings ?? dish.recipe.servings });

export type ItemCheck = {
  itemId: string;
  name: string;
  /** Bedarf für die gewählten Portionen, alle Stellen im Rezept zusammen */
  need: Amount[];
  /** Mengen, die sich rechnen lassen (für die Notiz und „Bitte prüfen“) */
  measured: Amount[];
  /** Für welche der gewählten Gerichte (Titel) */
  dishes: string[];
  stock: Amount[];
  expired: Amount[];
  listed: Amount[];
  others: { title: string; amounts: Amount[] }[];
  result: CheckResult;
  /** Bedarf je Gericht, falls sich die Menge auf der Liste nicht eintragen lässt */
  notes: { title: string; amounts: Amount[] }[];
};

const pick = ({ quantity, unit }: Amount): Amount => ({ quantity, unit });

/** Was die Gerichte von einem Artikel brauchen */
function amountsIn(kitchen: Kitchen, { recipe, servings }: Portion, itemId: string): Amount[] {
  return (kitchen.ingredients.get(recipe.id) ?? [])
    .filter((i) => resolveMergedItem(i.item_id, kitchen.items) === itemId)
    .map((i) => scale(pick(i), servings, recipe.servings));
}
const measuredIn = (kitchen: Kitchen, portion: Portion, itemId: string) => amountsIn(kitchen, portion, itemId).filter((a) => !isLoose(a));

/** Je Artikel einmal: Bedarf aller `own` zusammen gegen Vorrat, Listen und was `others` schon beanspruchen. Gerundet wird erst am Ende. */
export function checkDishes(kitchen: Kitchen, own: readonly Portion[], others: readonly Portion[], today: string): ItemCheck[] {
  const itemIds = new Set(own.flatMap((p) => (kitchen.ingredients.get(p.recipe.id) ?? []).map((i) => resolveMergedItem(i.item_id, kitchen.items))));
  return [...itemIds].map((itemId) => {
    const item = kitchen.items.get(itemId);
    const of = <T extends { item_id: string }>(rows: readonly T[]) => rows.filter((r) => resolveMergedItem(r.item_id, kitchen.items) === itemId);
    const amounts = own.flatMap((p) => amountsIn(kitchen, p, itemId));
    const entries = of(kitchen.entries);
    const claims = claimsOf(kitchen, itemId, others, entries, new Set(own.map((p) => p.recipe.title)));
    const claimed = claims.flatMap((c) => c.amounts);
    const posts = of(kitchen.stock);
    const stock = posts.filter((s) => !isExpired(s, today)).map(pick);
    const listed = entries.map(pick);
    return {
      itemId,
      name: item?.name ?? '…',
      need: summarize(amounts),
      measured: summarize(amounts.filter((a) => !isLoose(a))),
      dishes: [...new Set(own.filter((p) => amountsIn(kitchen, p, itemId).length).map((p) => p.recipe.title))],
      stock,
      expired: posts.filter((s) => isExpired(s, today)).map(pick),
      listed,
      others: claims,
      result: check({ own: amounts, others: claimed, stock, listed, staple: item?.is_staple === true }),
      notes: notesFor(kitchen, itemId, own, others, claims, stock, listed),
    };
  });
}

/**
 * Notiz je Titel, als wären die Gerichte nacheinander auf ihrer Rezeptseite eingetragen worden: So ersetzen sich die Notizen von
 * Woche und Rezeptseite, statt sich zu verdoppeln. Ist dasselbe Rezept mehrmals geplant, steht der gemeinsame Bedarf darin.
 */
function notesFor(kitchen: Kitchen, itemId: string, own: readonly Portion[], others: readonly Portion[], claims: ItemCheck['others'], stock: Amount[], listed: Amount[]): ItemCheck['notes'] {
  const titles = [...new Set(own.map((p) => p.recipe.title))];
  const claimed = claims.filter((c) => !titles.includes(c.title)).flatMap((c) => c.amounts);
  return titles.flatMap((title) => {
    const amounts = [...own, ...others].filter((p) => p.recipe.title === title).flatMap((p) => measuredIn(kitchen, p, itemId));
    if (!amounts.length) return [];
    const { state, missing } = check({ own: amounts, others: claimed, stock, listed, staple: false });
    claimed.push(...amounts);
    return state === 'have' ? [] : [{ title, amounts: missing ? [missing] : summarize(amounts) }];
  });
}

/** In der Notiz kurz, und ohne das Zeichen, das dort Teile trennt */
export const noteOwner = (title: string): string => {
  const plain = [...title.replace(/\s*·\s*/g, ' ')];
  return t('recipes.list.note', { title: plain.length > 50 ? `${plain.slice(0, 49).join('')}…` : plain.join('') });
};
export const noteText = (amounts: readonly Amount[]): string => amounts.map(amountText).join(' + ');

/** Mengen, die für ein Gericht nur als Notiz auf der Liste stehen (Gegenstück zu noteText) */
function notedFor(title: string, notes: readonly string[]): Amount[] {
  const owner = `${noteOwner(title)} `;
  return notes
    .filter((note) => note.startsWith(owner))
    .flatMap((note) => note.slice(owner.length).split(' + '))
    .flatMap((text) => {
      const [, number, unit] = /^([\d.]+(?:,\d+)?)\s*(.*)$/.exec(text.trim()) ?? [];
      return number ? [{ quantity: Number(number.replaceAll('.', '').replace(',', '.')), unit: unit ? unitFromLabel(unit) : null }] : [];
    });
}

/**
 * Die fehlende Menge kommt jetzt auf die Liste: Eine frühere Notiz dafür fällt weg. Ist dasselbe Rezept noch einmal geplant, steckt dessen
 * Bedarf mit in der Notiz, dann bleibt der Rest stehen.
 */
export function settledNote({ dishes: titles, others, result: { missing } }: ItemCheck, part: string): string | null {
  const title = titles.find((one) => part.startsWith(`${noteOwner(one)} `));
  if (!title || !missing) return part;
  if (!others.some((o) => o.title === title)) return null;
  const { dim } = unitBase(missing.unit);
  const rest = summarize(notedFor(title, [part])).flatMap(({ quantity, unit }) => {
    const left = quantity! - (unitBase(unit).dim === dim ? missing.quantity : 0);
    return left > 0.006 ? [{ quantity: left, unit }] : [];
  });
  return rest.length ? `${noteOwner(title)} ${noteText(rest)}` : null;
}

/**
 * Was andere Gerichte noch beanspruchen. Steht ihr Bedarf schon als Notiz auf der Liste, wird er mitgekauft und zählt hier nicht noch
 * einmal, sonst käme er ein zweites Mal als Menge dazu.
 */
function claimsOf(kitchen: Kitchen, itemId: string, others: readonly Portion[], entries: readonly ShoppingEntryRow[], ownTitles: ReadonlySet<string>) {
  const notes = entries.flatMap((e) => (e.note ?? '').split(NOTE_SEPARATOR));
  const noted = new Map<string, Map<UnitDimension, number>>();
  return others.flatMap((p) => {
    const { title } = p.recipe;
    const measured = summarize(measuredIn(kitchen, p, itemId));
    if (!noted.has(title)) {
      const pool = new Map<UnitDimension, number>();
      if (!ownTitles.has(title)) for (const { quantity, unit } of summarize(notedFor(title, notes))) pool.set(unitBase(unit).dim, quantity!);
      noted.set(title, pool);
    }
    const pool = noted.get(title)!;
    const amounts = measured.flatMap(({ quantity, unit }) => {
      const { dim } = unitBase(unit);
      const there = pool.get(dim) ?? 0;
      pool.set(dim, Math.max(0, there - quantity!));
      const left = quantity! - there;
      // In der Notiz steht die Menge gerundet
      return left > (there ? Math.max(quantity! * 0.01, 0.006) : 0) ? [{ quantity: left, unit }] : [];
    });
    return amounts.length ? [{ title, amounts }] : [];
  });
}

export type RecipeView = {
  /** Zutaten in ihrer Reihenfolge, Mengen für die gewählten Portionen */
  rows: { row: IngredientRow; amount: Amount; check: ItemCheck }[];
  /** je Artikel einmal */
  checks: ItemCheck[];
};

/** Die nächste offene Planung eines Rezepts: zuerst nach Tag und Mahlzeit, dann Vorgemerktes ohne Tag */
export function mealOf(kitchen: Kitchen, recipeId: string, today: string): Dish | null {
  return dishes(kitchen, today).filter((m) => m.recipe.id === recipeId).sort(byDay)[0] ?? null;
}

/** Das eigene Gericht (die nächste offene Planung) zählt nie bei den anderen mit, weitere Planungen desselben Rezepts schon */
export function viewRecipe(kitchen: Kitchen, recipe: RecipeRow, servings: number, today: string): RecipeView {
  const meal = mealOf(kitchen, recipe.id, today);
  const others = dishes(kitchen, today).filter((m) => m.id !== meal?.id && isSettled(m));
  const checks = checkDishes(kitchen, [{ recipe, servings }], others.map(portionOf), today);
  const byItem = new Map(checks.map((c) => [c.itemId, c]));
  return {
    rows: (kitchen.ingredients.get(recipe.id) ?? []).map((row) => ({
      row,
      amount: scale(pick(row), servings, recipe.servings),
      check: byItem.get(resolveMergedItem(row.item_id, kitchen.items))!,
    })),
    checks,
  };
}

// ------------------------------------------------------------------------------------------------ Woche

export const byDay = (a: MealRow, b: MealRow): number =>
  (a.planned_on ?? '9999').localeCompare(b.planned_on ?? '9999') || SLOTS.indexOf(a.slot ?? 'dinner') - SLOTS.indexOf(b.slot ?? 'dinner') || a.created_at.localeCompare(b.created_at) || (a.id < b.id ? -1 : 1);

/** Einkauf für die Woche ab `monday`: alle offenen Gerichte ab heute zusammen, Gerichte außerhalb der Woche zählen als andere */
export function viewWeek(kitchen: Kitchen, monday: string, today: string): { dishes: Dish[]; checks: ItemCheck[] } {
  const all = dishes(kitchen, today);
  const sunday = addDays(monday, 6);
  const own = all.filter((m) => m.planned_on && m.planned_on >= monday && m.planned_on <= sunday).sort(byDay);
  const others = all.filter((m) => !own.includes(m) && isSettled(m));
  return { dishes: own, checks: checkDishes(kitchen, own.map(portionOf), others.map(portionOf), today) };
}
