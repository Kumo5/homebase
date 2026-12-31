import { lazy } from 'react';
import { UtensilsCrossed } from 'lucide-react';
import type { ModuleManifest } from '@/shared/modules/types';
import { recipeTables } from './data/tables';

/** Rezepte, Wochenplan und Kochen (Phase 8): Zutaten sind bekannte Artikel und werden mit Vorrat und Einkaufslisten abgeglichen. */
export const recipesModule: ModuleManifest = {
  id: 'recipes',
  title: 'module.recipes',
  description: 'module.recipes.description',
  icon: UtensilsCrossed,
  accent: 'recipes',
  path: '/rezepte',
  nav: 'more',
  order: 50,
  hideable: true,
  page: lazy(() => import('./pages/RecipesPage')),
  dashboardTile: lazy(() => import('./components/RecipesTile')),
  homeWidget: lazy(() => import('./components/RecipesWidget')),
  todaySource: lazy(() => import('./components/RecipesToday')),
  tileSizes: ['small', 'wide', 'large'],
  search: () => import('./search').then((m) => m.search),
  quickAdd: { label: 'quickAdd.recipe', onlyInSheet: true, to: '/rezepte?neu=rezept' },
  syncTables: recipeTables,
  importRules: () => import('./data/importRules').then((m) => m.importRules),
};
