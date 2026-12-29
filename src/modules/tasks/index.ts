import { lazy } from 'react';
import { ListTodo } from 'lucide-react';
import type { ModuleManifest } from '@/shared/modules/types';
import { tasksTables } from './data/tables';

/** Aufgaben. Der Putzplan (modules/cleaning) ist ein eigener Bereich auf denselben Tabellen, angemeldet werden sie hier. */
export const tasksModule: ModuleManifest = {
  id: 'tasks',
  title: 'module.tasks',
  description: 'module.tasks.description',
  icon: ListTodo,
  accent: 'tasks',
  path: '/aufgaben',
  nav: 'primary',
  order: 20,
  hideable: true,
  page: lazy(() => import('./pages/TasksPage')),
  dashboardTile: lazy(() => import('./components/TasksTile')),
  homeWidget: lazy(() => import('./components/TasksWidget')),
  tileSizes: ['small', 'wide', 'large'],
  homeMark: lazy(() => import('./components/TasksMark')),
  todaySource: lazy(() => import('./components/TasksToday')),
  search: () => import('./search').then((m) => m.search),
  quickAdd: { label: 'quickAdd.task', to: '/aufgaben?ansicht=heute&neu=aufgabe' },
  syncTables: tasksTables,
  importRules: () => import('./data/importRules').then((m) => m.importRules),
};
