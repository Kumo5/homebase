import { lazy } from 'react';
import { SprayCan } from 'lucide-react';
import type { ModuleManifest } from '@/shared/modules/types';

/** Putzplan mit Wochendienst. Nur Oberfläche: Tabellen, Rechnung und Speichern gehören zu den Aufgaben (modules/tasks/api.ts). */
export const cleaningModule: ModuleManifest = {
  id: 'cleaning',
  title: 'module.cleaning',
  description: 'module.cleaning.description',
  icon: SprayCan,
  accent: 'cleaning',
  path: '/putzplan',
  nav: 'primary',
  order: 22,
  hideable: true,
  page: lazy(() => import('./pages/CleaningPage')),
  dashboardTile: lazy(() => import('./components/CleaningTile')),
  homeWidget: lazy(() => import('./components/CleaningWidget')),
  tileSizes: ['small', 'wide', 'large'],
  homeMark: lazy(() => import('./components/CleaningMark')),
  todaySource: lazy(() => import('./components/CleaningToday')),
  search: () => import('@/modules/tasks/api').then((m) => m.searchIn('putzplan')),
  quickAdd: { label: 'quickAdd.cleaning', onlyInSheet: true, to: '/putzplan?ansicht=bereiche&neu=putzaufgabe' },
};
