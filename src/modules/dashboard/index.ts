import { lazy } from 'react';
import { House } from 'lucide-react';
import type { ModuleManifest } from '@/shared/modules/types';

export const dashboardModule: ModuleManifest = {
  id: 'dashboard',
  title: 'module.dashboard',
  icon: House,
  accent: 'default',
  path: '/',
  nav: 'start',
  order: 0,
  hideable: false,
  page: lazy(() => import('./pages/DashboardPage')),
};
