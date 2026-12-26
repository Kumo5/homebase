import { useMemo } from 'react';
import { t } from '@/shared/i18n';
import { WidgetList } from '@/shared/ui/home-widget';
import { useRecentRecipes } from '../data/useRecent';

/** Widget „Rezepte“: die auf diesem Gerät zuletzt angesehenen */
export default function RecipesWidget() {
  const recipes = useRecentRecipes();
  const rows = useMemo(() => recipes?.map((r) => ({ key: r.id, text: r.title })), [recipes]);
  return rows ? <WidgetList items={rows} empty={t('recipes.tile.none')} /> : null;
}
