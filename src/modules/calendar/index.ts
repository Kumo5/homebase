import { lazy } from 'react';
import { Calendar } from 'lucide-react';
import type { ModuleManifest } from '@/shared/modules/types';
import { calendarTables } from './data/tables';

/** Kalender (Phase 6a: Termine und Agenda). Woche, Monat und Feiertage folgen in 6b. */
export const calendarModule: ModuleManifest = {
  id: 'calendar',
  title: 'module.calendar',
  description: 'module.calendar.description',
  icon: Calendar,
  accent: 'calendar',
  path: '/kalender',
  nav: 'primary',
  order: 25,
  hideable: true,
  page: lazy(() => import('./pages/CalendarPage')),
  dashboardTile: lazy(() => import('./components/CalendarTile')),
  homeWidget: lazy(() => import('./components/CalendarWidget')),
  tileSizes: ['small', 'wide', 'large'],
  tileStart: 'wide',
  homeMark: lazy(() => import('./components/CalendarMark')),
  todaySource: lazy(() => import('./components/CalendarToday')),
  search: () => import('./search').then((m) => m.search),
  quickAdd: { label: 'quickAdd.event', to: '/kalender?neu=termin' },
  syncTables: calendarTables,
  importRules: () => import('./data/importRules').then((m) => m.importRules),
};
