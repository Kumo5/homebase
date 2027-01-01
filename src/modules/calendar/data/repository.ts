import type { HomebaseDB } from '@/shared/db/database';
import { createRow, restoreRow, softDeleteRow, updateRow } from '@/shared/db/repository';
import { AppError } from '@/shared/errors/errors';
import { addDays, daysBetween } from '@/shared/lib/days';
import { formatRecurrence, parseRecurrence } from '@/shared/recurrence/recurrence';
import type { ColorName } from '@/shared/ui/colors';
import { changedDay, changeId, isPlanned, plannedDay, type DayContent } from './occurrences';
import type { Reminder } from './reminder';
import { changeWriteSchema, EVENT_LOCATION_MAX, EVENT_TITLE_MAX, eventWriteSchema, type ChangeRow, type EventRow } from './tables';

/**
 * Datenzugriff des Kalenders. Alles läuft lokal über das Basis-Repository (Outbox → Sync).
 * Die Oberfläche ruft nur diese Funktionen auf, nie Dexie direkt zum Schreiben.
 */
export type CalendarContext = { userId: string; householdId: string };

export type DayInput = {
  title: string;
  starts_on: string;
  /** leer = ganztägig */
  start_time: string | null;
  ends_on: string;
  end_time: string | null;
  location: string | null;
  notes: string | null;
  color: ColorName;
  /** Mitgliedschaften */
  participants: string[];
};

export type EventInput = DayInput & {
  recurrence: string | null;
  /** Erinnerung in Minuten vor dem Beginn, null = keine; gilt für die ganze Serie */
  reminder_minutes: Reminder | null;
  visibility: 'household' | 'private';
};

const clip = (text: string, max: number) => [...text].slice(0, max).join('');

export function cleanDay(input: DayInput): DayInput {
  const title = clip(input.title.replace(/\s+/g, ' ').trim(), EVENT_TITLE_MAX);
  if (!title) throw new AppError('validation.required');
  const start = input.start_time || null;
  return {
    title,
    starts_on: input.starts_on,
    start_time: start,
    ends_on: input.ends_on,
    end_time: start ? input.end_time || null : null,
    location: clip((input.location ?? '').replace(/\s+/g, ' ').trim(), EVENT_LOCATION_MAX) || null,
    notes: input.notes?.trim() || null,
    color: input.color,
    participants: [...new Set(input.participants)],
  };
}

export function cleanEvent(input: EventInput): EventInput {
  const day = cleanDay(input);
  return {
    ...day,
    participants: input.visibility === 'private' ? [] : day.participants,
    recurrence: input.recurrence || null,
    reminder_minutes: input.reminder_minutes,
    visibility: input.visibility,
  };
}

export function inTransaction<T>(db: HomebaseDB, work: () => Promise<T>): Promise<T> {
  // household_members gehört dazu, weil putRow dort die Gast-Sperre prüft
  return db.transaction(
    'rw',
    [db.rows('calendar_events'), db.rows('calendar_event_changes'), db.rows('household_members'), db._outbox],
    work,
  );
}

export async function openEvent(db: HomebaseDB, ctx: CalendarContext, id: string): Promise<EventRow> {
  const event = (await db.rows('calendar_events').get(id)) as EventRow | undefined;
  if (!event || event.deleted_at || event.household_id !== ctx.householdId) throw new AppError('calendar.error.gone');
  return event;
}

const changesOf = async (db: HomebaseDB, eventId: string) =>
  (await db.rows('calendar_event_changes').where('event_id').equals(eventId).toArray()) as ChangeRow[];

export async function createEvent(db: HomebaseDB, ctx: CalendarContext, input: EventInput, now = new Date()): Promise<EventRow> {
  const data = { ...cleanEvent(input), moved_to_private: false };
  eventWriteSchema.parse({ ...data, deleted_at: null });
  return (await createRow(db, 'calendar_events', data, ctx, now)) as EventRow;
}

/** Darf dieses Konto den Termin auf „Nur für mich“ stellen? (Die Datenbank prüft dasselbe.) */
export function canMakePrivate(event: Pick<EventRow, 'created_by'>, userId: string): boolean {
  return event.created_by === userId;
}

/** An welchen Tagen findet er statt? Ein anderes Ende der Wiederholung ändert den Rhythmus nicht. */
export function rhythmOf(event: Pick<EventInput, 'starts_on' | 'recurrence'>): string {
  const rule = parseRecurrence(event.recurrence);
  return rule ? `${event.starts_on} ${formatRecurrence({ ...rule, until: null })}` : 'once';
}

const same = (a: unknown, b: unknown) => (Array.isArray(a) && Array.isArray(b) ? a.join() === b.join() : a === b);

/**
 * Als privat geöffnet, inzwischen auf einem anderen eigenen Gerät freigegeben: abbrechen. Sonst stünde privat Gemeintes
 * plötzlich bei allen.
 */
function assertStillPrivate(event: EventRow, base: { visibility?: EventInput['visibility'] }) {
  if (base.visibility === 'private' && event.visibility === 'household') throw new AppError('calendar.error.shared');
}

/** Gehört zusammen: Nur die Hälfte davon zu übernehmen, ergäbe womöglich ein Ende vor dem Beginn */
const WHEN = ['starts_on', 'start_time', 'ends_on', 'end_time', 'recurrence'];

/** Was im Formular nicht angefasst wurde, bleibt, wie es jetzt ist (vielleicht hat es gerade jemand anderes geändert). */
function keepUntouched<T extends DayInput>(current: T, base: T, input: T): T {
  const result = { ...input };
  const keys = Object.keys(input) as (keyof T)[];
  const whenTouched = keys.some((key) => WHEN.includes(String(key)) && !same(input[key], base[key]));
  for (const key of keys) {
    if (WHEN.includes(String(key)) ? !whenTouched : same(input[key], base[key])) result[key] = current[key];
  }
  return result;
}

/** Änderung an der ganzen Serie in einen einzeln geänderten Tag übernehmen, soweit er dort nicht abweicht */
function carryOver(day: DayContent, before: EventInput, after: EventInput): DayContent {
  const result = { ...day };
  const length = (e: DayInput) => daysBetween(e.starts_on, e.ends_on);
  if (day.title === before.title) result.title = after.title;
  if (day.location === before.location) result.location = after.location;
  if (day.notes === before.notes) result.notes = after.notes;
  if (day.color === before.color) result.color = after.color;
  if (same(day.participants, before.participants)) result.participants = after.participants;
  if (day.start_time === before.start_time && day.end_time === before.end_time && length(day) === length(before)) {
    result.start_time = after.start_time;
    result.end_time = after.end_time;
    result.ends_on = addDays(day.starts_on, length(after));
  }
  return result;
}

const sameDay = (a: DayContent, b: DayContent) => (Object.keys(a) as (keyof DayContent)[]).every((key) => same(a[key], b[key]));

/**
 * Termin ändern; bei einer Serie alle Tage. „Für alle → nur für mich“ ist ein Umzug: Die gemeinsame Zeile wird endgültig
 * gelöscht und behält den Inhalt, den die anderen schon kennen; alles Neue steht nur in einer privaten Kopie mit neuer ID.
 * Ändert sich der Rhythmus, fallen einzeln geänderte Tage weg (die Oberfläche warnt vorher).
 * `base`: der Stand beim Öffnen des Formulars, in derselben Schreibweise wie `input`.
 */
export function updateEvent(
  db: HomebaseDB,
  ctx: CalendarContext,
  id: string,
  input: EventInput,
  now = new Date(),
  base?: EventInput,
): Promise<EventRow> {
  return inTransaction(db, async () => {
    const event = await openEvent(db, ctx, id);
    if (base && input.visibility === 'private') assertStillPrivate(event, base);
    const current: EventInput = {
      ...plannedDay(event, event.starts_on),
      recurrence: event.recurrence,
      reminder_minutes: event.reminder_minutes ?? null,
      visibility: event.visibility,
    };
    const data = cleanEvent(base ? keepUntouched(current, cleanEvent(base), cleanEvent(input)) : input);
    const makePrivate = event.visibility === 'household' && data.visibility === 'private';
    const share = event.visibility === 'private' && data.visibility === 'household';
    const keepDays = rhythmOf(data) === rhythmOf(current);
    const changes = await changesOf(db, id);

    if (makePrivate) {
      if (!canMakePrivate(event, ctx.userId)) throw new AppError('calendar.error.notCreator');
      await updateRow(db, 'calendar_events', id, { deleted_at: now.toISOString(), moved_to_private: true }, now);
      const copy = await createEvent(db, ctx, data, now);
      for (const change of keepDays ? changes : []) {
        if (change.deleted_at) continue;
        const day = changedDay(change);
        const content = day ? { ...carryOver(day, current, data), participants: [] } : null;
        await putDay(db, ctx, copy, change.original_on, content, change.cancelled, now);
      }
      return copy;
    }

    const touched = (Object.keys(data) as (keyof EventInput)[]).some((key) => !same(data[key], current[key]));
    if (!touched) return event;
    eventWriteSchema.parse({ ...event, ...data });
    const updated = (await updateRow(db, 'calendar_events', id, data, now)) as EventRow;
    for (const change of changes) {
      const patch: Partial<ChangeRow> = {};
      // Mit dem Termin zusammen freigeben, auch Gelöschtes: Sonst verwirft der Server spätere Änderungen an diesem Tag
      if (share && change.visibility !== 'household') patch.visibility = 'household';
      if (!change.deleted_at) {
        const day = changedDay(change);
        if (!keepDays) patch.deleted_at = now.toISOString();
        else if (day) {
          const next = carryOver(day, current, data);
          if (!sameDay(day, next)) Object.assign(patch, next);
        }
      }
      if (Object.keys(patch).length) {
        changeWriteSchema.parse({ ...change, ...patch });
        await updateRow(db, 'calendar_event_changes', change.id, patch, now);
      }
    }
    return updated;
  });
}

export function deleteEvent(db: HomebaseDB, ctx: CalendarContext, id: string, now = new Date()) {
  return inTransaction(db, async () => {
    await openEvent(db, ctx, id);
    return softDeleteRow(db, 'calendar_events', id, now);
  });
}

/** „Rückgängig“ nach dem Löschen. Ein privat gestellter Termin kommt nie zurück. */
export function restoreEvent(db: HomebaseDB, id: string, now = new Date()) {
  return inTransaction(db, async () => {
    const event = (await db.rows('calendar_events').get(id)) as EventRow | undefined;
    if (!event || event.moved_to_private) return undefined;
    return restoreRow(db, 'calendar_events', id, now);
  });
}

const NO_CONTENT = {
  title: null,
  starts_on: null,
  start_time: null,
  ends_on: null,
  end_time: null,
  location: null,
  notes: null,
  participants: [],
};

async function putDay(
  db: HomebaseDB,
  ctx: CalendarContext,
  event: EventRow,
  originalOn: string,
  content: DayContent | null,
  cancelled: boolean,
  now: Date,
): Promise<ChangeRow> {
  const id = changeId(event.id, originalOn);
  const values = {
    ...(content ?? { ...NO_CONTENT, color: event.color }),
    cancelled,
    event_id: event.id,
    original_on: originalOn,
    visibility: event.visibility,
  };
  changeWriteSchema.parse(values);
  if (await db.rows('calendar_event_changes').get(id)) {
    return (await updateRow(db, 'calendar_event_changes', id, { ...values, deleted_at: null }, now)) as ChangeRow;
  }
  return (await createRow(db, 'calendar_event_changes', { id, ...values }, ctx, now)) as ChangeRow;
}

async function openDay(db: HomebaseDB, ctx: CalendarContext, eventId: string, originalOn: string) {
  const event = await openEvent(db, ctx, eventId);
  if (!event.recurrence || !isPlanned(event, originalOn)) throw new AppError('calendar.error.gone');
  const row = (await db.rows('calendar_event_changes').get(changeId(eventId, originalOn))) as ChangeRow | undefined;
  return { event, change: row && !row.deleted_at ? row : undefined };
}

/** „Nur diesen Termin“ einer Serie ändern (auch auf einen anderen Tag legen) */
export function updateDay(
  db: HomebaseDB,
  ctx: CalendarContext,
  eventId: string,
  originalOn: string,
  input: DayInput,
  now = new Date(),
  base?: DayInput & { visibility?: EventInput['visibility'] },
): Promise<void> {
  return inTransaction(db, async () => {
    const { event, change } = await openDay(db, ctx, eventId, originalOn);
    if (base) assertStillPrivate(event, base);
    if (change?.cancelled) throw new AppError('calendar.error.gone');
    const current: DayInput = (change && changedDay(change)) ?? plannedDay(event, originalOn);
    const data = cleanDay(base ? keepUntouched(current, cleanDay(base), cleanDay(input)) : input);
    if (event.visibility === 'private') data.participants = [];
    if (!sameDay(data, current)) await putDay(db, ctx, event, originalOn, data, false, now);
  });
}

/** „Nur diesen Termin“ absagen. Was an dem Tag schon geändert war, bleibt für „Rückgängig“ gemerkt. */
export function cancelDay(db: HomebaseDB, ctx: CalendarContext, eventId: string, originalOn: string, now = new Date()): Promise<void> {
  return inTransaction(db, async () => {
    const { event, change } = await openDay(db, ctx, eventId, originalOn);
    if (!change?.cancelled) await putDay(db, ctx, event, originalOn, change ? changedDay(change) : null, true, now);
  });
}

/** Abgesagten Tag wieder eintragen, mit dem, was vorher einzeln geändert war */
export function restoreDay(db: HomebaseDB, ctx: CalendarContext, eventId: string, originalOn: string, now = new Date()): Promise<void> {
  return inTransaction(db, async () => {
    const { change } = await openDay(db, ctx, eventId, originalOn);
    if (!change?.cancelled) return;
    if (changedDay(change)) await updateRow(db, 'calendar_event_changes', change.id, { cancelled: false }, now);
    else await softDeleteRow(db, 'calendar_event_changes', change.id, now);
  });
}

/** Einzelne Änderung zurücknehmen: Der Tag ist wieder wie die ganze Serie */
export function resetDay(db: HomebaseDB, ctx: CalendarContext, eventId: string, originalOn: string, now = new Date()): Promise<void> {
  return inTransaction(db, async () => {
    const { change } = await openDay(db, ctx, eventId, originalOn);
    if (change) await softDeleteRow(db, 'calendar_event_changes', change.id, now);
  });
}
