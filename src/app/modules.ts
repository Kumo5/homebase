import { lazy } from 'react';
import { Palette } from 'lucide-react';
import { catalogTables } from '@/shared/catalog/tables';
import { foundationTables } from '@/shared/household/tables';
import type { ModuleManifest } from '@/shared/modules/types';
import type { SyncTableConfig } from '@/shared/sync/types';
import { calendarModule } from '@/modules/calendar';
import { cleaningModule } from '@/modules/cleaning';
import { dashboardModule } from '@/modules/dashboard';
import { financeModule } from '@/modules/finance';
import { notesModule } from '@/modules/notes';
import { pantryModule } from '@/modules/pantry';
import { recipesModule } from '@/modules/recipes';
import { settingsModule } from '@/modules/settings';
import { shoppingModule } from '@/modules/shopping';
import { tasksModule } from '@/modules/tasks';

/**
 * Modul-Registry: Hier werden alle Module der App eingetragen (Muster: docs/ARCHITEKTUR.md, Abschnitt 4).
 * Ein neues Modul = Manifest in src/modules/<modul>/index.ts + eine Zeile hier.
 */
export const modules: readonly ModuleManifest[] = [
  dashboardModule,
  shoppingModule,
  tasksModule,
  cleaningModule,
  calendarModule,
  pantryModule,
  notesModule,
  financeModule,
  recipesModule,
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

/**
 * Alle Tabellen für die Sync-Engine, in Upload-Reihenfolge: zuerst das Fundament (Haushalt,
 * Mitgliedschaft, Profil), dann der gemeinsame Katalog (Kategorien, Geschäfte, bekannte Artikel),
 * dann die Module. Eltern stehen immer vor ihren Kindern (geprüft von checkUploadOrder). Kommt eine Tabelle dazu: LOCAL_DB_VERSION
 * in src/shared/db/database.ts um 1 erhöhen.
 */
export const syncTables: readonly SyncTableConfig[] = [
  ...foundationTables,
  ...catalogTables,
  ...modules.flatMap((m) => m.syncTables ?? []),
];
