import { lazy } from 'react';
import { ShoppingBasket } from 'lucide-react';
import type { ModuleManifest } from '@/shared/modules/types';
import { shoppingTables } from './data/tables';

/**
 * Einkauf (Phase 3a). Bekannte Artikel, Kategorien und Geschäfte gehören zum gemeinsamen Katalog
 * (src/shared/catalog) und werden in src/app/modules.ts vor den Modulen registriert.
 */
export const shoppingModule: ModuleManifest = {
  id: 'shopping',
  title: 'module.shopping',
  description: 'module.shopping.description',
  icon: ShoppingBasket,
  accent: 'shopping',
  path: '/einkauf',
  nav: 'primary',
  order: 10,
  hideable: true,
  page: lazy(() => import('./pages/ShoppingPage')),
  dashboardTile: lazy(() => import('./components/ShoppingTile')),
  homeWidget: lazy(() => import('./components/ShoppingWidget')),
  tileSizes: ['small', 'wide', 'large'],
  homeMark: lazy(() => import('./components/ShoppingMark')),
  search: () => import('./search').then((m) => m.search),
  quickAdd: { label: 'quickAdd.shopping', title: 'quickAdd.shopping.title', content: lazy(() => import('./components/QuickAddToList')) },
  syncTables: shoppingTables,
  importRules: () => import('./data/importRules').then((m) => m.importRules),
};
