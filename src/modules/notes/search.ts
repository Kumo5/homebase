import { t } from '@/shared/i18n';
import type { SearchProvider } from '@/shared/search/types';
import { plainText } from './data/markdown';
import { withoutPhotos } from './data/photoText';
import type { NoteRow } from './data/tables';
import { preview, visibleNotes } from './data/views';

/** Notizen: Titel, Text ohne Markdown-Zeichen und Fotos, Stichwörter. Zuletzt Geändertes zuerst. */
export const search: SearchProvider = async ({ db, userId, householdId, personal }) => {
  const rows = (await db.rows('notes').where('household_id').equals(householdId).toArray()) as NoteRow[];
  return visibleNotes(rows, userId).map((note) => ({
    id: note.id,
    title: note.title,
    teaser: preview(note),
    fields: [
      { text: plainText(withoutPhotos(note.body_md)) },
      ...(note.tags.length ? [{ label: t('search.notes.tags'), text: note.tags.join(', ') }] : []),
    ],
    isPrivate: !personal && note.visibility === 'private',
    to: `/notizen?notiz=${note.id}`,
    // „Zurück“ in der Notiz führt zu den Treffern
    state: { from: 'suche' },
  }));
};
