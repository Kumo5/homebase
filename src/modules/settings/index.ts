import { lazy } from 'react';
import { Settings } from 'lucide-react';
import type { ModuleManifest } from '@/shared/modules/types';

export const settingsModule: ModuleManifest = {
  id: 'settings',
  title: 'module.settings',
  description: 'module.settings.description',
  icon: Settings,
  accent: 'default',
  path: '/einstellungen',
  nav: 'home',
  order: 1000,
  hideable: false,
  page: lazy(() => import('./pages/SettingsPage')),
};
