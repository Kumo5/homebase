import { z } from 'zod';
import type { SyncRow, SyncTableConfig } from '@/shared/sync/types';
import { isNoteColor } from './colors';
import { onNoteCollision } from './copies';
import { NOTE_BODY_MAX, NOTE_TITLE_MAX } from './limits';

/** Tabelle der Notizen (Migration 0018_notizen). Die Regeln hier sind dieselben wie in der Datenbank. */

const timestamp = z.string().min(1);

export { NOTE_BODY_MAX, NOTE_TITLE_MAX };
export const TAGS_MAX = 10;
export const TAG_MAX = 30;

/** Die Datenbank zählt Zeichen, JavaScript zählt ein Emoji doppelt */
const maxChars = (max: number) => (value: string) => [...value].length <= max;

const content = {
  title: z.string().min(1).refine(maxChars(NOTE_TITLE_MAX)),
  /** Markdown; Abhak-Listen stehen als „- [ ] …“ im Text */
  body_md: z.string().refine(maxChars(NOTE_BODY_MAX)),
  tags: z.array(z.string().min(1).refine(maxChars(TAG_MAX))).max(TAGS_MAX),
  /** gilt für alle, die die Notiz sehen */
  pinned: z.boolean(),
  visibility: z.enum(['household', 'private']),
  /** Name oder #rrggbb (0026); fehlt in Zeilen, die vor der Farbe auf dieses Gerät kamen */
  color: z.string().nullish(),
  /** Rest einer gemeinsamen Notiz, die jemand privat gestellt hat (bleibt endgültig gelöscht, docs/SYNC.md 4b) */
  moved_to_private: z.boolean(),
  deleted_at: timestamp.nullable(),
};

const movedIsDeleted = (row: { moved_to_private: boolean; visibility: string; deleted_at: string | null }) =>
  !row.moved_to_private || (row.visibility === 'household' && row.deleted_at !== null);

export const noteSchema = z
  .looseObject({
    id: z.uuid(),
    household_id: z.uuid(),
    created_by: z.uuid(),
    created_at: timestamp,
    updated_at: timestamp,
    server_updated_at: timestamp,
    ...content,
  })
  .refine(movedIsDeleted);

/** Prüft eine Notiz vor dem lokalen Speichern: So bleibt nichts im Gerät hängen, was der Server ablehnen würde. */
export const noteWriteSchema = z.looseObject({ ...content, color: z.string().refine(isNoteColor).nullish() }).refine(movedIsDeleted);

export type NoteRow = z.infer<typeof noteSchema>;

export const notesTables: SyncTableConfig[] = [
  {
    name: 'notes',
    schema: noteSchema as z.ZodType<SyncRow>,
    scope: 'household',
    indexes: ['household_id'],
    // Privat gestellt, aber noch nicht hochgeladen: darf kein Download zurücknehmen (docs/SYNC.md 4b)
    keepPending: (row) => row.moved_to_private === true,
    // Gleichzeitig geändert: Die neuere Fassung gilt, die andere bleibt als eigene Notiz (docs/SYNC.md 4f)
    onCollision: onNoteCollision,
  },
];
