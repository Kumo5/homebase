import type { HomebaseDB } from '@/shared/db/database';
import type { RecipeRow } from './tables';

/**
 * „Zuletzt angesehen“ für die Kachel auf der Startseite. Merkt sich nur dieses Gerät, je Haushalt, in der lokalen Datenbank des
 * Kontos: Am Rezept ändert sich nichts, hochgeladen wird es nie, und Abmelden löscht es mit.
 */
export const RECENT_MAX = 3;
/** ein paar mehr merken: Gelöschte fallen heraus, die Kachel soll dann trotzdem voll sein */
const REMEMBER = 10;
const metaKey = (householdId: string) => `recipes_recent:${householdId}`;

export async function readRecent(db: HomebaseDB, householdId: string): Promise<string[]> {
  const value = (await db._meta.get(metaKey(householdId)))?.value;
  return Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : [];
}

export async function rememberRecipe(db: HomebaseDB, householdId: string, recipeId: string): Promise<void> {
  await db.transaction('rw', db._meta, async () => {
    const before = await readRecent(db, householdId);
    if (before[0] === recipeId) return;
    await db._meta.put({ key: metaKey(householdId), value: [recipeId, ...before.filter((id) => id !== recipeId)].slice(0, REMEMBER) });
  });
}

/** Zuletzt angesehene Rezepte; sind es zu wenige, kommen die neuesten dahinter */
export function tileRecipes(recipes: readonly RecipeRow[], recent: readonly string[], max = RECENT_MAX): RecipeRow[] {
  const active = recipes.filter((r) => !r.deleted_at);
  const seen = recent.flatMap((id) => active.find((r) => r.id === id) ?? []);
  const newest = active.filter((r) => !recent.includes(r.id)).sort((a, b) => b.created_at.localeCompare(a.created_at) || a.title.localeCompare(b.title, 'de'));
  return [...seen, ...newest].slice(0, max);
}
