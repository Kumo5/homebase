import { lazy } from 'react';
import { NotebookPen } from 'lucide-react';
import type { ModuleManifest } from '@/shared/modules/types';
import { notesTables } from './data/tables';

/** Notizen (Phase 5c): Markdown-Text mit Abhak-Listen und Stichwörtern, gemeinsam oder nur für sich. */
export const notesModule: ModuleManifest = {
  id: 'notes',
  title: 'module.notes',
  description: 'module.notes.description',
  icon: NotebookPen,
  accent: 'notes',
  path: '/notizen',
  nav: 'more',
  order: 30,
  hideable: true,
  page: lazy(() => import('./pages/NotesPage')),
  dashboardTile: lazy(() => import('./components/NotesTile')),
  syncTables: notesTables,
  importRules: () => import('./data/importRules').then((m) => m.importRules),
};
