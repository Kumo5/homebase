import { text } from '@/shared/import/read';
import type { FileRow, ImportRules } from '@/shared/import/types';
import { isNoteColor } from './colors';
import { cleanTags } from './content';
import { NOTE_TITLE_MAX } from './limits';
import { isPhotoLine, photoHome, photoPaths, replacePhotos } from './photoText';

const LEFT_OVER_PHOTO = /!\[[^\]\n]*\]\(datei:[^)\n]*\)/g;

/** Text mit neuen Fotopfaden. Fotos, die nicht in der Datei stecken, fallen weg, sonst blieben leere Rahmen stehen */
const bodyOf = (row: FileRow, next: (path: string) => string | null): string =>
  typeof row.body_md !== 'string'
    ? ''
    : row.body_md
        .split('\n')
        .flatMap((line) => {
          if (!isPhotoLine(line)) return [line.replace(LEFT_OVER_PHOTO, '')];
          const path = next(photoPaths(line)[0]!);
          return path ? [replacePhotos(line, () => path)] : [];
        })
        .join('\n');

export const importRules: ImportRules = {
  notes: {
    area: 'module.notes',
    one: 'import.table.note',
    many: 'import.table.notes',
    read: (row) => ({
      title: text(row.title, NOTE_TITLE_MAX),
      body_md: bodyOf(row, () => null),
      tags: cleanTags(Array.isArray(row.tags) ? row.tags.filter((tag): tag is string => typeof tag === 'string') : []),
      pinned: row.pinned === true,
      color: isNoteColor(row.color) ? row.color : null,
      visibility: row.visibility,
      moved_to_private: false,
    }),
    photos: {
      paths: (row) => (typeof row.body_md === 'string' ? photoPaths(row.body_md) : []),
      fields: (file, next) => ({ body_md: bodyOf(file, next) }),
      place: (name, content, target) => photoHome(name, { ...target, visibility: content.visibility === 'private' ? 'private' : 'household' }),
    },
  },
};
