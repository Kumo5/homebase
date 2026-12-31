/** Stand im Kochmodus, nur auf diesem Gerät: bis „Fertig“, höchstens einen Tag */
export type CookProgress = { step: number; servings: number; mealId: string | null };
const DAY_MS = 24 * 60 * 60 * 1000;
const keyOf = (recipeId: string) => `homebase.cooking.${recipeId}`;

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export function readProgress(recipeId: string, now = Date.now(), storage: Store = localStorage): CookProgress | null {
  try {
    const { at, step, servings, mealId } = JSON.parse(storage.getItem(keyOf(recipeId)) ?? '') as CookProgress & { at: number };
    if (!(now - at < DAY_MS) || !Number.isInteger(step) || !Number.isInteger(servings)) return null;
    return { step, servings, mealId: typeof mealId === 'string' ? mealId : null };
  } catch {
    return null;
  }
}

/** null = fertig */
export function keepProgress(recipeId: string, progress: CookProgress | null, now = Date.now(), storage: Store = localStorage): void {
  try {
    if (progress) storage.setItem(keyOf(recipeId), JSON.stringify({ ...progress, at: now }));
    else storage.removeItem(keyOf(recipeId));
  } catch {
    // privater Modus: Der Stand gilt dann nur, solange die Seite offen ist
  }
}
