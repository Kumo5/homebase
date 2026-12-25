import { t } from '@/shared/i18n';
import type { SearchProvider } from '@/shared/search/types';
import { loadKitchen } from './data/kitchen';
import { resolveMergedItem } from '@/shared/catalog/repository';

/** Rezepte: Titel, Zutaten, Stichwörter und Schritte */
export const search: SearchProvider = async ({ db, householdId }) => {
  const { recipes, ingredients, items } = await loadKitchen(db, householdId);
  return recipes.map((recipe) => {
    const names = (ingredients.get(recipe.id) ?? []).map((i) => items.get(resolveMergedItem(i.item_id, items))?.name).filter(Boolean);
    return {
      id: recipe.id,
      title: recipe.title,
      detail: recipe.minutes ? t('recipes.minutes', { count: recipe.minutes }) : undefined,
      fields: [
        ...(names.length ? [{ label: t('recipes.ingredients'), text: [...new Set(names)].join(', ') }] : []),
        ...(recipe.tags.length ? [{ label: t('search.notes.tags'), text: recipe.tags.join(', ') }] : []),
        ...(recipe.instructions ? [{ label: t('recipes.steps'), text: recipe.instructions }] : []),
      ],
      to: `/rezepte?rezept=${recipe.id}`,
      state: { from: 'suche' },
    };
  });
};
