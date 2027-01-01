import { z } from 'zod';
import { daysBetween, isDayBetween, MAX_DAY } from '@/shared/lib/days';
import { parseRecurrence } from '@/shared/recurrence/recurrence';
import type { SyncRow, SyncTableConfig } from '@/shared/sync/types';
import { COLOR_NAMES } from '@/shared/ui/colors';

/** Tabellen des Kalenders (Migration 0020_kalender). Die Regeln hier sind dieselben wie in der Datenbank. */

/** Geburtstage liegen oft vor 2000, deshalb reicht der Kalender weiter zurück als die Aufgaben */
export const MIN_EVENT_DAY = '1900-01-01';
export const MAX_DURATION_DAYS = 366;
export const EVENT_TITLE_MAX = 200;
export const EVENT_LOCATION_MAX = 200;
export const EVENT_NOTES_MAX = 5000;

export const isEventDay = (value: unknown): value is string => isDayBetween(value, MIN_EVENT_DAY, MAX_DAY);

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

/** Die Datenbank zählt Zeichen, JavaScript zählt ein Emoji doppelt */
const maxChars = (max: number) => (value: string) => [...value].length <= max;

const startDay = z.string().refine((value) => isEventDay(value));
/** Der letzte Tag darf bis zu 366 Tage hinter dem Beginn liegen, also auch knapp hinter MAX_DAY */
const endDay = z.string().refine((value) => isDayBetween(value, MIN_EVENT_DAY, '2201-12-31'));
/** „18:30“; vom Server kommt „18:30:00“ */
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d(\.\d+)?)?$/).nullable();

const details = {
  /** leer = ganztägig */
  start_time: time,
  end_time: time,
  location: z.string().refine(maxChars(EVENT_LOCATION_MAX)).nullable(),
  notes: z.string().refine(maxChars(EVENT_NOTES_MAX)).nullable(),
  color: z.enum(COLOR_NAMES),
  /** IDs der Mitgliedschaften (nicht der Konten) */
  participants: z.array(z.uuid()).max(50),
  visibility: z.enum(['household', 'private']),
};

const eventContent = {
  ...details,
  title: z.string().min(1).refine(maxChars(EVENT_TITLE_MAX)),
  starts_on: startDay,
  /** letzter Tag (einschließlich) */
  ends_on: endDay,
  /** Wiederholung als RRULE-Teilmenge (shared/recurrence) */
  recurrence: z.string().refine((value) => parseRecurrence(value) !== null).nullable(),
  /** Erinnerung in Minuten vor dem Beginn (0029), gilt für die ganze Serie; leer = keine */
  reminder_minutes: z.literal([0, 10, 60, 1440]).nullish(),
  /** Rest eines gemeinsamen Termins, den jemand privat gestellt hat (bleibt endgültig gelöscht, docs/SYNC.md 4b) */
  moved_to_private: z.boolean(),
};

const changeContent = {
  ...details,
  event_id: z.uuid(),
  /** welcher Tag der Serie */
  original_on: startDay,
  /** abgesagt; dann ist der Rest egal */
  cancelled: z.boolean(),
  title: eventContent.title.nullable(),
  starts_on: startDay.nullable(),
  ends_on: endDay.nullable(),
};

type When = { starts_on: string | null; start_time: string | null; ends_on: string | null; end_time: string | null };

/** Dauer und Ende (in 0020 als „constraint …_dauer“ und „…_ende“) */
export function whenFits(row: When): boolean {
  if (!row.starts_on || !row.ends_on) return !row.end_time || Boolean(row.start_time);
  const days = daysBetween(row.starts_on, row.ends_on);
  if (days < 0 || days > MAX_DURATION_DAYS) return false;
  if (!row.end_time) return true;
  return Boolean(row.start_time) && (days > 0 || row.end_time.slice(0, 5) >= row.start_time!.slice(0, 5));
}

const eventFits = (row: z.infer<z.ZodObject<typeof eventContent>> & { deleted_at: string | null }) =>
  whenFits(row) &&
  !(row.visibility === 'private' && row.participants.length) &&
  (!row.moved_to_private || (row.visibility === 'household' && row.deleted_at !== null));

const changeFits = (row: z.infer<z.ZodObject<typeof changeContent>>) =>
  whenFits(row) && (row.cancelled || Boolean(row.title && row.starts_on && row.ends_on));

export const eventSchema = z.looseObject({ ...base, ...eventContent }).refine(eventFits);
export const changeSchema = z.looseObject({ ...base, ...changeContent }).refine(changeFits);

/** Prüfen vor dem lokalen Speichern: So bleibt nichts im Gerät hängen, was der Server ablehnen würde. */
export const eventWriteSchema = z.looseObject({ ...eventContent, deleted_at: base.deleted_at }).refine(eventFits);
export const changeWriteSchema = z.looseObject(changeContent).refine(changeFits);

export type EventRow = z.infer<typeof eventSchema>;
/** Ein einzelner Tag einer Serie: abgesagt oder der vollständige Termin für diesen Tag */
export type ChangeRow = z.infer<typeof changeSchema>;

export const calendarTables: SyncTableConfig[] = [
  {
    name: 'calendar_events',
    schema: eventSchema as z.ZodType<SyncRow>,
    scope: 'household',
    indexes: ['household_id'],
    // Privat gestellt, aber noch nicht hochgeladen: darf kein Download zurücknehmen (docs/SYNC.md 4b)
    keepPending: (row) => row.moved_to_private === true,
  },
  {
    name: 'calendar_event_changes',
    schema: changeSchema as z.ZodType<SyncRow>,
    scope: 'household',
    indexes: ['household_id', 'event_id'],
    references: { event_id: 'calendar_events' },
    partOf: 'event_id',
  },
];
