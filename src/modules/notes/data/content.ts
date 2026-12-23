import { t } from '@/shared/i18n';
import { NOTE_BODY_MAX as BODY_MAX, NOTE_TITLE_MAX as TITLE_MAX } from './limits';
import { plainText } from './markdown';
import { ignoringFolders, photoPaths } from './photoText';

/** Das, was man beim Bearbeiten einer Notiz ändert */
export type NoteContent = { title: string; body_md: string; tags: string[] };

export const EMPTY_NOTE: NoteContent = { title: '', body_md: '', tags: [] };

/** So lang wird ein Titel höchstens, wenn er aus der ersten Zeile entsteht */
const DERIVED_TITLE_MAX = 60;

const cut = (value: string, max: number) => (value.length <= max ? value : [...value].slice(0, max).join(''));
/** Nullzeichen und halbe Emojis nimmt Postgres nicht an */
const storable = (value: string) =>
  value.replace(/\u0000/g, '').replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '');

/** Wie im Server (notes_guard): ohne Leere und Doppelte, höchstens 10 zu je 30 Zeichen. Ein „#“ davor fällt weg. */
export function cleanTags(tags: readonly string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of tags) {
    const tag = cut(storable(raw).replace(/\s+/g, ' ').trim().replace(/^#+\s*/, ''), 30).trim();
    const key = tag.toLowerCase();
    if (!tag || seen.has(key)) continue;
    seen.add(key);
    result.push(tag);
  }
  return result.slice(0, 10);
}

/** Titel aus der ersten Textzeile, wenn man keinen eingibt */
export function deriveTitle(body: string, unescape = true): string {
  const line = plainText(body, unescape).split('\n').find((l) => l.trim());
  if (!line) return t(photoPaths(body).length ? 'notes.photo' : 'notes.untitled');
  const chars = [...line.trim()];
  return chars.length <= DERIVED_TITLE_MAX ? chars.join('') : `${chars.slice(0, DERIVED_TITLE_MAX - 1).join('').trimEnd()}…`;
}

export function isBlank(content: NoteContent): boolean {
  return !content.title.trim() && !content.body_md.trim();
}

export function cleanContent(content: NoteContent): NoteContent {
  const body_md = cut(storable(content.body_md).replace(/\r\n?/g, '\n'), BODY_MAX);
  const title = cut(storable(content.title).replace(/\s+/g, ' ').trim(), TITLE_MAX).trim();
  return { title: title || deriveTitle(body_md), body_md, tags: cleanTags(content.tags) };
}

/** Fürs Bearbeiten: Ein Titel, der nur die erste Zeile wiederholt, bleibt leer und folgt weiter dem Text */
export function toDraft(note: NoteContent): NoteContent {
  // Bis 2026-12-23 blieben Rückstriche im Titel stehen
  const derived = note.title === deriveTitle(note.body_md) || note.title === deriveTitle(note.body_md, false);
  return { title: derived ? '' : note.title, body_md: note.body_md, tags: note.tags };
}

export function equalContent(a: NoteContent, b: NoteContent): boolean {
  return a.title === b.title && a.body_md === b.body_md && a.tags.length === b.tags.length && a.tags.every((tag, i) => tag === b.tags[i]);
}

/**
 * Gibt es etwas zu speichern? `opened` ist der Entwurf, wie er zuletzt geladen oder gespeichert wurde: Solange niemand etwas
 * ändert, wird nie gespeichert, auch wenn der gespeicherte Text heute anders bereinigt würde. `base` null = neue Notiz.
 */
export function hasChanges(draft: NoteContent, opened: NoteContent, base: NoteContent | null): boolean {
  if (!base) return !isBlank(draft);
  return !equalContent(draft, opened) && !equalContent(cleanContent(draft), base);
}

/** Gleicher Inhalt, wenn man von Häkchen und dem Ordner der Fotos absieht: Nur deswegen soll keine zweite Fassung entstehen */
export function sameText(a: NoteContent, b: NoteContent): boolean {
  const unchecked = (body: string) => ignoringFolders(body).replace(/^(\s*(?:>\s*)*(?:[-*+]|\d+[.)])\s+)\[[xX]\]/gm, '$1[ ]').trimEnd();
  return equalContent({ ...a, body_md: unchecked(a.body_md) }, { ...b, body_md: unchecked(b.body_md) });
}
