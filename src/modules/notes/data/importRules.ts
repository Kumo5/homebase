import { text } from '@/shared/import/read';
import type { ImportRules } from '@/shared/import/types';
import { cleanTags } from './content';
import { NOTE_TITLE_MAX } from './limits';
import { withoutPhotos } from './photoText';

/** Fotos stecken nicht in der Datei: Ihre Zeilen fallen weg, sonst blieben leere Rahmen stehen */
const LEFT_OVER_PHOTO = /!\[[^\]\n]*\]\(datei:[^)\n]*\)/g;

export const importRules: ImportRules = {
  notes: {
    area: 'module.notes',
    one: 'import.table.note',
    many: 'import.table.notes',
    read: (row) => ({
      title: text(row.title, NOTE_TITLE_MAX),
      body_md: typeof row.body_md === 'string' ? withoutPhotos(row.body_md).replace(LEFT_OVER_PHOTO, '') : '',
      tags: cleanTags(Array.isArray(row.tags) ? row.tags.filter((tag): tag is string => typeof tag === 'string') : []),
      pinned: row.pinned === true,
      visibility: row.visibility,
      moved_to_private: false,
    }),
  },
};
