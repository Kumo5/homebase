import { useLiveQuery } from 'dexie-react-hooks';
import { useData } from '@/shared/sync/DataProvider';
import { readRecent, tileRecipes } from './recent';
import type { RecipeRow } from './tables';

/** Die auf diesem Gerät zuletzt angesehenen Rezepte, danach die neuesten; undefined = lädt noch */
export function useRecentRecipes(max?: number): RecipeRow[] | undefined {
  const { db, householdId } = useData();
  const data = useLiveQuery(async () => {
    const [rows, recent] = await Promise.all([db.rows('recipes').where('household_id').equals(householdId).toArray(), readRecent(db, householdId)]);
    return { householdId, recipes: tileRecipes(rows as RecipeRow[], recent, max) };
  }, [db, householdId, max]);
  // Beim Haushaltswechsel liefert die Abfrage kurz noch den alten Stand: nichts davon zeigen
  return data?.householdId === householdId ? data.recipes : undefined;
}
