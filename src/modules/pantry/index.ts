import { lazy } from 'react';
import { Refrigerator } from 'lucide-react';
import type { ModuleManifest } from '@/shared/modules/types';
import { pantryTables } from './data/tables';

/**
 * Vorrat (Phase 4a): Posten mit Lagerort und Ablaufdatum. Die Artikel kommen aus dem gemeinsamen Katalog
 * (src/shared/catalog), damit Einkauf, Vorrat und später Rezepte dieselben Artikel benutzen.
 */
export const pantryModule: ModuleManifest = {
  id: 'pantry',
  title: 'module.pantry',
  description: 'module.pantry.description',
  icon: Refrigerator,
  accent: 'pantry',
  path: '/vorrat',
  nav: 'more',
  order: 20,
  hideable: true,
  page: lazy(() => import('./pages/PantryPage')),
  dashboardTile: lazy(() => import('./components/PantryTile')),
  homeWidget: lazy(() => import('./components/PantryWidget')),
  tileSizes: ['small', 'wide', 'large'],
  homeMark: lazy(() => import('./components/PantryMark')),
  search: () => import('./search').then((m) => m.search),
  syncTables: pantryTables,
  importRules: () => import('./data/importRules').then((m) => m.importRules),
};
