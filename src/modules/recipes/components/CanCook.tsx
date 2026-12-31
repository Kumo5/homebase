import { useMemo } from 'react';
import { t } from '@/shared/i18n';
import { whatCanICook, type Cookable } from '../data/cook';
import type { Kitchen } from '../data/kitchen';
import { RecipeList } from './RecipeList';

const NAMES = 4;
const listed = (names: readonly string[]) => (names.length > NAMES ? t('recipes.can.more', { names: names.slice(0, NAMES).join(', '), count: names.length - NAMES }) : names.join(', '));

function lineOf({ missing, ask, claimed, expiring }: Cookable): string | undefined {
  const parts = [
    missing.length ? t(missing.length === 1 ? 'recipes.can.missing.one' : 'recipes.can.missing.many', { count: missing.length, names: listed(missing) }) : null,
    ask.length ? t('recipes.can.ask', { count: ask.length, names: listed(ask) }) : null,
    ...claimed.map((c) => t('recipes.can.claimed', { name: c.name, titles: c.titles.map((title) => `„${title}“`).join(', ') })),
    expiring ? t(expiring.days === 0 ? 'recipes.can.today' : expiring.days === 1 ? 'recipes.can.tomorrow' : 'recipes.can.days', { name: expiring.name, days: expiring.days }) : null,
  ].filter(Boolean);
  return parts.length ? parts.join('. ') : undefined;
}

/** „Was kann ich kochen?“: alle Rezepte nach dem, was zu Hause ist */
export function CanCook({ kitchen, today, activeId, replace }: { kitchen: Kitchen; today: string; activeId: string | null; replace: boolean }) {
  const all = useMemo(() => whatCanICook(kitchen, today), [kitchen, today]);
  const hasIngredients = (c: Cookable) => Boolean(kitchen.ingredients.get(c.recipe.id)?.length);
  const groups = [
    { title: t('recipes.can.all'), rows: all.filter((c) => hasIngredients(c) && !c.missing.length && !c.ask.length) },
    { title: t('recipes.can.some'), rows: all.filter((c) => hasIngredients(c) && (c.missing.length || c.ask.length)) },
    { title: t('recipes.can.none'), rows: all.filter((c) => !hasIngredients(c)) },
  ];
  return groups.map(({ title, rows }) =>
    rows.length ? <RecipeList key={title} title={title} recipes={rows.map((c) => ({ recipe: c.recipe, line: lineOf(c) }))} kitchen={kitchen} activeId={activeId} replace={replace} /> : null,
  );
}
