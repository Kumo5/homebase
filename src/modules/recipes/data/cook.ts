import { resolveMergedItem } from '@/shared/catalog/repository';
import { unitBase } from '@/shared/catalog/units';
import { daysBetween, localToday } from '@/shared/lib/days';
import { isExpired, isExpiringSoon, type StockRow } from '@/modules/pantry/api';
import { check, isLoose, scale, summarize, type Amount } from './amounts';
import { dishes, isSettled, mealOf, portionOf, type Dish, type Kitchen, type Portion } from './kitchen';
import type { MealRow, RecipeRow } from './tables';

/** Kochen (VISION 6.4a, Teil 3): Abziehen vom Vorrat, Rückfragen, „Was kann ich kochen?“. Reine Rechnung ohne Datenbank. */

const round3 = (value: number) => Math.round(value * 1000) / 1000;
const pick = ({ quantity, unit }: Amount): Amount => ({ quantity, unit });

/** Steht etwas nicht Abgelaufenes im Vorrat? Nur dann gibt es „Vom Vorrat abziehen“ und „Was kann ich kochen?“ */
export const hasStock = (kitchen: Kitchen, today: string): boolean => kitchen.stock.some((s) => !isExpired(s, today));

function needsOf(kitchen: Kitchen, { recipe, servings }: Portion): Map<string, Amount[]> {
  const needs = new Map<string, Amount[]>();
  for (const row of kitchen.ingredients.get(recipe.id) ?? []) {
    const itemId = resolveMergedItem(row.item_id, kitchen.items);
    needs.set(itemId, [...(needs.get(itemId) ?? []), scale(pick(row), servings, recipe.servings)]);
  }
  return needs;
}

/** Posten eines Artikels ohne Abgelaufenes: zuerst, was am frühesten abläuft, dann der älteste */
function postsOf(kitchen: Kitchen, itemId: string, today: string): StockRow[] {
  const since = (s: StockRow) => s.stored_on ?? localToday(new Date(s.created_at));
  return kitchen.stock
    .filter((s) => resolveMergedItem(s.item_id, kitchen.items) === itemId && !isExpired(s, today))
    .sort((a, b) => (a.expires_on ?? '9999').localeCompare(b.expires_on ?? '9999') || since(a).localeCompare(since(b)) || a.created_at.localeCompare(b.created_at) || (a.id < b.id ? -1 : 1));
}

export type TakeItem = {
  itemId: string;
  name: string;
  /** vergleichbarer Vorrat vorher und nachher; nachher leer = aufgebraucht */
  before: Amount[];
  after: Amount[];
  takes: { id: string; quantity: number; unit: string | null }[];
};
export type TakePlan = {
  items: TakeItem[];
  /** steht im Vorrat, lässt sich aber nicht (ganz) rechnen */
  manual: { itemId: string; name: string; need: Amount[]; stock: Amount[] }[];
};

/** Was beim Kochen vom Vorrat abginge. Gerechnet wird nur innerhalb derselben Art; reicht es nicht, wird genommen, was da ist. */
export function planTake(kitchen: Kitchen, portion: Portion, today: string): TakePlan {
  const plan: TakePlan = { items: [], manual: [] };
  for (const [itemId, needs] of needsOf(kitchen, portion)) {
    const posts = postsOf(kitchen, itemId, today);
    if (!posts.length) continue;
    const name = kitchen.items.get(itemId)?.name ?? '…';
    const open: Amount[] = needs.filter(isLoose);
    const item: TakeItem = { itemId, name, before: [], after: [], takes: [] };
    for (const need of summarize(needs.filter((a) => !isLoose(a)))) {
      const { dim } = unitBase(need.unit);
      const fitting = posts.filter((s) => !isLoose(s) && unitBase(s.unit).dim === dim);
      if (!fitting.length) {
        open.push(need);
        continue;
      }
      let left = need.quantity!;
      const rests: Amount[] = [];
      for (const post of fitting) {
        const { factor } = unitBase(post.unit);
        const there = post.quantity! * factor;
        const taken = Math.min(left, there);
        if (taken > 0) item.takes.push({ id: post.id, quantity: taken, unit: need.unit });
        left -= taken;
        const rest = round3((there - taken) / factor);
        if (rest > 0) rests.push({ quantity: rest, unit: post.unit });
      }
      item.before.push(...summarize(fitting));
      item.after.push(...summarize(rests));
    }
    if (item.takes.length) plan.items.push(item);
    if (open.length) plan.manual.push({ itemId, name, need: summarize(open), stock: summarize(posts) });
  }
  return plan;
}

/**
 * Vor „Gekocht“ nachfragen? `again`: Diese Planung ist schon gekocht oder das Rezept war heute schon dran. `otherDay`: Die nächste
 * Planung ist erst an einem späteren Tag. `meal` = die Planung, die dann als gekocht gilt; null = zusätzlich, ohne Planung.
 */
export function cookQuestion(kitchen: Kitchen, recipeId: string, mealId: string | null, today: string): { ask: 'again' | 'otherDay' | null; meal: Dish | null } {
  const next = mealId ? null : mealOf(kitchen, recipeId, today);
  const chosen = mealId ? (kitchen.meals.find((m) => m.id === mealId && !m.cooked_at) ?? null) : next;
  const recipe = kitchen.recipes.find((r) => r.id === recipeId);
  const meal = chosen && recipe ? { ...chosen, recipe } : null;
  const later = Boolean(meal?.planned_on && meal.planned_on > today);
  const cookedToday = kitchen.meals.some((m: MealRow) => m.recipe_id === recipeId && m.cooked_at && localToday(new Date(m.cooked_at)) === today);
  if ((mealId && !meal) || cookedToday) return { ask: 'again', meal: later && !mealId ? null : meal };
  return { ask: later ? 'otherDay' : null, meal };
}

// ------------------------------------------------------------------------------------------------ Was kann ich kochen?

export type Cookable = {
  recipe: RecipeRow;
  /** Namen der Zutaten */
  missing: string[];
  ask: string[];
  /** anderen Gerichten versprochen: Ohne sie wäre es da */
  claimed: { name: string; titles: string[] }[];
  /** verbraucht etwas, das in höchstens 3 Tagen abläuft */
  expiring: { name: string; days: number } | null;
};

/** Offener Anspruch der anderen Gerichte: was davon schon auf einer Liste steht, geht nicht vom Vorrat ab */
function openClaims(claims: readonly Amount[], listed: readonly Amount[]): Amount[] {
  const onList = summarize(listed.filter((a) => !isLoose(a)));
  return summarize(claims).flatMap(({ quantity, unit }) => {
    const rest = round3(quantity! - (onList.find((a) => a.unit === unit)?.quantity ?? 0));
    return rest > 0 ? [{ quantity: rest, unit }] : [];
  });
}

/** Alle Rezepte, sortiert nach dem, was zu Hause ist: alles da, nur zu prüfen, dann nach Zahl der fehlenden Zutaten; ohne Zutaten am Ende */
export function whatCanICook(kitchen: Kitchen, today: string): Cookable[] {
  const settled = dishes(kitchen, today).filter(isSettled);
  const claimsOf = settled.map((dish) => ({ dish, needs: needsOf(kitchen, portionOf(dish)) }));
  const listed = new Map<string, Amount[]>();
  for (const entry of kitchen.entries) {
    const itemId = resolveMergedItem(entry.item_id, kitchen.items);
    listed.set(itemId, [...(listed.get(itemId) ?? []), pick(entry)]);
  }
  const posts = new Map<string, StockRow[]>();
  const stockOf = (itemId: string) => {
    if (!posts.has(itemId)) posts.set(itemId, postsOf(kitchen, itemId, today));
    return posts.get(itemId)!;
  };

  const result = kitchen.recipes.map((recipe): Cookable => {
    const own = mealOf(kitchen, recipe.id, today);
    const cookable: Cookable = { recipe, missing: [], ask: [], claimed: [], expiring: null };
    for (const [itemId, need] of needsOf(kitchen, { recipe, servings: recipe.servings })) {
      const item = kitchen.items.get(itemId);
      const name = item?.name ?? '…';
      const stock = stockOf(itemId);
      const soon = stock.find((s) => isExpiringSoon(s, today));
      if (soon) {
        const days = daysBetween(today, soon.expires_on!);
        if (!cookable.expiring || days < cookable.expiring.days) cookable.expiring = { name, days };
      }
      const others = claimsOf.filter((c) => c.dish.id !== own?.id).flatMap(({ dish, needs }) => {
        const amounts = (needs.get(itemId) ?? []).filter((a) => !isLoose(a));
        return amounts.length ? [{ title: dish.recipe.title, amounts }] : [];
      });
      const claims = openClaims(others.flatMap((o) => o.amounts), listed.get(itemId) ?? []);
      const input = { own: need, stock: stock.map(pick), listed: [], staple: item?.is_staple === true };
      const { state } = check({ ...input, others: claims });
      if (state === 'have' || state === 'staple') continue;
      // Zwei Arten von Mengen, aber gar nichts da: Das fehlt, da ist nichts zu prüfen
      (state === 'ask' && stock.length ? cookable.ask : cookable.missing).push(name);
      if (claims.length && check({ ...input, others: [] }).state === 'have') cookable.claimed.push({ name, titles: [...new Set(others.map((o) => o.title))] });
    }
    return cookable;
  });
  const empty = (c: Cookable) => (kitchen.ingredients.get(c.recipe.id)?.length ? 0 : 1);
  const group = (c: Cookable) => (c.missing.length ? c.missing.length + 1 : c.ask.length ? 1 : 0);
  return result.sort(
    (a, b) =>
      empty(a) - empty(b) ||
      group(a) - group(b) ||
      (a.expiring?.days ?? Infinity) - (b.expiring?.days ?? Infinity) ||
      a.recipe.title.localeCompare(b.recipe.title, 'de') ||
      (a.recipe.id < b.recipe.id ? -1 : 1),
  );
}
