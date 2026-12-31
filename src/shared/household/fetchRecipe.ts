import { AppError } from '@/shared/errors/errors';
import type { TextKey } from '@/shared/i18n';
import { getSupabase } from '@/shared/supabase/client';

/** Was die Serverfunktion homebase-import-recipe von einer Rezeptseite zurückgibt */
export type FetchedRecipe = { title: string; servings: number | null; minutes: number | null; ingredients: string[]; steps: string[] };

const MESSAGES: Record<string, TextKey> = {
  invalid_link: 'recipes.link.error.link',
  not_signed_in: 'recipes.link.error.signIn',
  second_factor_required: 'recipes.link.error.signIn',
  not_allowed: 'recipes.link.error.notAllowed',
  unreachable: 'recipes.link.error.unreachable',
  blocked: 'recipes.link.error.blocked',
  no_recipe: 'recipes.link.error.noRecipe',
  too_many_imports: 'recipes.link.error.tooMany',
};

const whole = (value: unknown) => (typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : null);
const lines = (value: unknown) => (Array.isArray(value) ? value.filter((line): line is string => typeof line === 'string') : []);

/** Rezept von einer Webseite holen. Nur nach einem Tipp aufrufen: Der Link kann von einer anderen App stammen. */
export async function fetchRecipe(householdId: string, url: string): Promise<FetchedRecipe> {
  const { data, error } = await getSupabase().functions.invoke<{ recipe?: Record<string, unknown> }>('homebase-import-recipe', { body: { household_id: householdId, url } });
  if (error) {
    const response = (error as { context?: unknown }).context;
    if (!(response instanceof Response)) throw new AppError('recipes.link.error.offline');
    const body = (await response.json().catch(() => null)) as { error?: string } | null;
    throw new AppError(MESSAGES[body?.error ?? ''] ?? 'recipes.link.error.server');
  }
  const recipe = data?.recipe;
  if (!recipe) throw new AppError('recipes.link.error.server');
  return {
    title: typeof recipe.title === 'string' ? recipe.title : '',
    servings: whole(recipe.servings),
    minutes: whole(recipe.minutes),
    ingredients: lines(recipe.ingredients),
    steps: lines(recipe.steps),
  };
}
