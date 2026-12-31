import { useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { mondayOf } from '@/shared/lib/days';
import { useData } from '@/shared/sync/DataProvider';
import { byDay } from './kitchen';
import type { MealRow, RecipeRow, Slot } from './tables';

/** Ein geplantes Gericht an seinem Tag, für den Kalender und die Karte „Heute“ */
export type DishLine = { key: string; day: string; slot: Slot | null; title: string; recipeId: string | null; cooked: boolean };

export function dishLines(meals: readonly MealRow[], recipes: readonly RecipeRow[]): Map<string, DishLine[]> {
  const titles = new Map(recipes.filter((r) => !r.deleted_at).map((r) => [r.id, r.title]));
  const days = new Map<string, DishLine[]>();
  for (const meal of [...meals].sort(byDay)) {
    const title = meal.recipe_id ? titles.get(meal.recipe_id) : meal.title;
    if (meal.deleted_at || !meal.planned_on || !title) continue;
    const line = { key: meal.id, day: meal.planned_on, slot: meal.slot, title, recipeId: meal.recipe_id, cooked: meal.cooked_at !== null };
    days.set(line.day, [...(days.get(line.day) ?? []), line]);
  }
  return days;
}

/** Live und nur aus dem aktiven Haushalt; undefined = lädt noch */
export function useDishLines(): ReadonlyMap<string, readonly DishLine[]> | undefined {
  const { db, householdId } = useData();
  const data = useLiveQuery(async () => {
    const rows = (table: string) => db.rows(table).where('household_id').equals(householdId).toArray();
    const [meals, recipes] = await Promise.all([rows('meal_plan_entries'), rows('recipes')]);
    return { householdId, meals: meals as MealRow[], recipes: recipes as RecipeRow[] };
  }, [db, householdId]);
  return useMemo(() => (data?.householdId === householdId ? dishLines(data.meals, data.recipes) : undefined), [data, householdId]);
}

/** Antippen öffnet das Rezept, freier Text den Wochenplan */
export const dishAddress = (line: Pick<DishLine, 'recipeId' | 'day'>): string =>
  line.recipeId ? `/rezepte?rezept=${line.recipeId}` : `/rezepte?ansicht=woche&woche=${mondayOf(line.day)}`;
