import { lazy } from 'react';
import { Wallet } from 'lucide-react';
import type { ModuleManifest } from '@/shared/modules/types';
import { financeTables } from './data/tables';

/** Finanzplaner (Phase 9, Teil 1): Einnahmen, Fixkosten und was davon übrig bleibt. Kein Haushaltsbuch, keine IBAN. */
export const financeModule: ModuleManifest = {
  id: 'finance',
  title: 'module.finance',
  description: 'module.finance.description',
  icon: Wallet,
  accent: 'finance',
  path: '/finanzen',
  nav: 'more',
  order: 40,
  hideable: true,
  membersOnly: true,
  page: lazy(() => import('./pages/FinancePage')),
  dashboardTile: lazy(() => import('./components/FinanceTile')),
  homeWidget: lazy(() => import('./components/FinanceWidget')),
  // Startet klein (Wunsch vom 2026-12-26): Auf einem herumliegenden iPad sollen keine Abbuchungen zu sehen sein, die gibt es erst ab Breit
  tileSizes: ['small', 'wide', 'large'],
  homeMark: lazy(() => import('./components/FinanceMark')),
  search: () => import('./search').then((m) => m.search),
  syncTables: financeTables,
  importRules: () => import('./data/importRules').then((m) => m.importRules),
};
