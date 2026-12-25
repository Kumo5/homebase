import { plainText } from './markdown';
import { withoutPhotos } from './photoText';
import type { NoteRow } from './tables';

const byChange = (a: NoteRow, b: NoteRow) => b.updated_at.localeCompare(a.updated_at) || a.id.localeCompare(b.id);

/** Nicht gelöschte Notizen, zuletzt Geändertes zuerst */
export function activeNotes(rows: readonly NoteRow[]): NoteRow[] {
  return rows.filter((n) => !n.deleted_at).sort(byChange);
}

/** Sichtbare Notizen. Fremdes Privates kommt nie vom Server; der Filter hier ist nur die zweite Sicherung. */
export function visibleNotes(rows: readonly NoteRow[], userId: string): NoteRow[] {
  return activeNotes(rows).filter((n) => n.visibility === 'household' || n.created_by === userId);
}

/** Alle Stichwörter der sichtbaren Notizen, ohne Doppelte (Groß- und Kleinschreibung egal), nach Alphabet */
export function allTags(notes: readonly NoteRow[]): string[] {
  const found = new Map<string, string>();
  for (const note of notes) for (const tag of note.tags) if (!found.has(tag.toLowerCase())) found.set(tag.toLowerCase(), tag);
  return [...found.values()].sort((a, b) => a.localeCompare(b, 'de', { sensitivity: 'base' }));
}

export function hasTag(note: NoteRow, tag: string): boolean {
  return note.tags.some((own) => own.toLowerCase() === tag.toLowerCase());
}

/** Jedes gesuchte Wort muss vorkommen: im Titel, im Text oder in einem Stichwort */
export function searchNotes(notes: readonly NoteRow[], query: string): NoteRow[] {
  const words = query.toLowerCase().split(/\s+/).map((w) => w.replace(/^#/, '')).filter(Boolean);
  if (!words.length) return [...notes];
  return notes.filter((n) => {
    const text = `${n.title}\n${plainText(n.body_md)}\n${withoutPhotos(n.body_md)}\n${n.tags.join('\n')}`.toLowerCase();
    return words.every((word) => text.includes(word));
  });
}

/** Vorschau in der Übersicht: Anfang des Textes ohne Markdown-Zeichen, ohne den Titel zu wiederholen */
export function preview(note: Pick<NoteRow, 'title' | 'body_md'>): string {
  // Der Anfang genügt; ein langer Text muss dafür nicht ganz durchgearbeitet werden
  const lines = plainText(withoutPhotos(note.body_md).slice(0, 600)).split('\n').filter(Boolean);
  if (lines[0] === note.title) lines.shift();
  return lines.join(' ').slice(0, 200);
}

export const TILE_MAX = 5;

/** Startseite: nur Angeheftetes */
export function tileNotes(notes: readonly NoteRow[]): { notes: NoteRow[]; more: boolean } {
  const pinned = notes.filter((n) => n.pinned);
  return { notes: pinned.slice(0, TILE_MAX), more: pinned.length > TILE_MAX };
}
