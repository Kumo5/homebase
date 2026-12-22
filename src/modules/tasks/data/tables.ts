import { z } from 'zod';
import { isDay } from '@/shared/lib/days';
import { parseRecurrence } from '@/shared/recurrence/recurrence';
import type { SyncRow, SyncTableConfig } from '@/shared/sync/types';

/** Tabellen der Aufgaben (Migration 0016_aufgaben). Die Regeln hier sind dieselben wie in der Datenbank. */

const timestamp = z.string().min(1);
const base = {
  id: z.uuid(),
  household_id: z.uuid(),
  created_by: z.uuid(),
  created_at: timestamp,
  updated_at: timestamp,
  deleted_at: timestamp.nullable(),
  server_updated_at: timestamp,
};

export const TASK_TITLE_MAX = 200;
export const TASK_NOTES_MAX = 5000;

/** Die Datenbank zählt Zeichen, JavaScript zählt ein Emoji doppelt */
const maxChars = (max: number) => (value: string) => [...value].length <= max;

const day = z.string().refine(isDay);

const content = {
  title: z.string().min(1).refine(maxChars(TASK_TITLE_MAX)),
  notes: z.string().refine(maxChars(TASK_NOTES_MAX)).nullable(),
  /** Kalendertag, „2026-12-29“ */
  due_on: day.nullable(),
  /** „18:30“; vom Server kommt „18:30:00“ */
  due_time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d(\.\d+)?)?$/).nullable(),
  /** Wiederholung als RRULE-Teilmenge (shared/recurrence) */
  recurrence: z.string().refine((value) => parseRecurrence(value) !== null).nullable(),
  /** ID der Mitgliedschaft (nicht des Kontos); null = niemand */
  assigned_to: z.uuid().nullable(),
  visibility: z.enum(['household', 'private']),
  /** Rest einer gemeinsamen Aufgabe, die jemand privat gestellt hat (bleibt endgültig gelöscht, docs/SYNC.md 4b) */
  moved_to_private: z.boolean(),
};

type Content = { [K in keyof typeof content]: z.infer<(typeof content)[K]> };

/** Regeln über mehrere Felder (in 0016 als „constraint tasks_…“) */
function fieldsFit(row: Content & { deleted_at: string | null }): boolean {
  if (!row.due_on && (row.due_time || row.recurrence)) return false;
  if (row.visibility === 'private' && row.assigned_to) return false;
  return !row.moved_to_private || (row.visibility === 'household' && row.deleted_at !== null);
}

export const taskSchema = z.looseObject({ ...base, ...content }).refine(fieldsFit);

/** Prüft eine Aufgabe vor dem lokalen Speichern: So bleibt nichts im Gerät hängen, was der Server ablehnen würde. */
export const taskWriteSchema = z.looseObject({ ...content, deleted_at: base.deleted_at }).refine(fieldsFit);

/** Einmal erledigt = eine Zeile (feste ID aus Aufgabe + Fälligkeit). Wieder geöffnet = deleted_at. */
export const completionSchema = z.looseObject({
  ...base,
  task_id: z.uuid(),
  /** für welche Fälligkeit; null bei einmaligen Aufgaben */
  due_on: day.nullable(),
  completed_at: timestamp,
  /** ID der Mitgliedschaft */
  completed_by: z.uuid(),
});

export type TaskRow = z.infer<typeof taskSchema>;
export type CompletionRow = z.infer<typeof completionSchema>;

export const tasksTables: SyncTableConfig[] = [
  {
    name: 'tasks',
    schema: taskSchema as z.ZodType<SyncRow>,
    scope: 'household',
    indexes: ['household_id'],
    references: { assigned_to: 'household_members' },
    // Privat gestellt, aber noch nicht hochgeladen: darf kein Download zurücknehmen (docs/SYNC.md 4b)
    keepPending: (row) => row.moved_to_private === true,
  },
  {
    name: 'task_completions',
    schema: completionSchema as z.ZodType<SyncRow>,
    scope: 'household',
    indexes: ['household_id', 'task_id'],
    references: { task_id: 'tasks', completed_by: 'household_members' },
  },
];
