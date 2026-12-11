import { lazy } from 'react';
import { Palette } from 'lucide-react';
import type { ModuleManifest } from '@/shared/modules/types';
import { dashboardModule } from '@/modules/dashboard';
import { settingsModule } from '@/modules/settings';

/**
 * Modul-Registry: Hier werden alle Module der App eingetragen (Muster: docs/ARCHITEKTUR.md, Abschnitt 4).
 * Ein neues Modul = Manifest in src/modules/<modul>/index.ts + eine Zeile hier.
 */
export const modules: readonly ModuleManifest[] = [
  dashboardModule,
  settingsModule,
  // Designübersicht: nur beim lokalen Entwickeln (npm run dev). Steht direkt im Bedingungs-Zweig,
  // damit der Build sie samt Seite komplett weglässt.
  ...(import.meta.env.DEV
    ? [
        {
          id: 'design',
          title: 'module.design',
          description: 'module.design.description',
          icon: Palette,
          accent: 'default',
          path: '/design',
          nav: 'more',
          order: 2000,
          hideable: false,
          page: lazy(() => import('./dev/DesignPage')),
        } satisfies ModuleManifest,
      ]
    : []),
];
