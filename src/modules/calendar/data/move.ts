import { addMonths, differenceInCalendarMonths, getDaysInMonth, setDate, startOfMonth } from 'date-fns';
import type { HomebaseDB } from '@/shared/db/database';
import { updateRow } from '@/shared/db/repository';
import { AppError } from '@/shared/errors/errors';
import { addDays, daysBetween, toDate, toDay } from '@/shared/lib/days';
import { formatRecurrence, nextOccurrence, parseRecurrence, weekdayOf, type Recurrence } from '@/shared/recurrence/recurrence';
import { plannedDay, type DayContent, type Occurrence } from './occurrences';
import { weekStart } from './periods';
import { inTransaction, openEvent, updateDay, updateEvent, type CalendarContext, type EventInput } from './repository';
import { changeWriteSchema, eventWriteSchema, isEventDay, type EventRow } from './tables';

/** Verschieben von Terminen (docs/ARCHITEKTUR.md „Termine verschieben“). Die Dauer bleibt immer gleich. */
export type MoveTo = {
  /** um so viele Tage */
  days: number;
  /** neuer Beginn „11:15“; null = Uhrzeit bleibt */
  time: string | null;
};

type When = Pick<DayContent, 'starts_on' | 'start_time' | 'ends_on' | 'end_time'>;

export const MOVE_STEP = 15;
const DAY = 24 * 60;
export const toMinutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
const toTime = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

/** Neuer Beginn auf der Viertelstunde; `by` = gezogene Minuten. null = kaum bewegt, bleibt */
export function snapTime(start: string, by: number): string | null {
  if (!Math.round(by / MOVE_STEP)) return null;
  const at = Math.round((toMinutes(start) + by) / MOVE_STEP) * MOVE_STEP;
  const time = toTime(Math.min(DAY - MOVE_STEP, Math.max(0, at)));
  return time === start ? null : time;
}

export function moved<T extends When>(item: T, { days, time }: MoveTo): T {
  const starts_on = addDays(item.starts_on, days);
  const length = daysBetween(item.starts_on, item.ends_on);
  if (!time || !item.start_time) return { ...item, starts_on, ends_on: addDays(starts_on, length) };
  if (!item.end_time) return { ...item, starts_on, start_time: time, ends_on: addDays(starts_on, length) };
  const end = toMinutes(time) + length * DAY + toMinutes(item.end_time) - toMinutes(item.start_time);
  return { ...item, starts_on, start_time: time, ends_on: addDays(starts_on, Math.floor(end / DAY)), end_time: toTime(end % DAY) };
}

/** Tage der Serie ab `from` (einschließlich), höchstens `max` */
function daysOf(rule: Recurrence, start: string, from: string, max: number): string[] {
  const days: string[] = [];
  let day: string | null = from <= start ? start : nextOccurrence(rule, start, addDays(from, -1));
  while (day && days.length < max) {
    days.push(day);
    day = nextOccurrence(rule, start, day);
  }
  return days;
}

/** Die letzten Tage einer Serie mit Ende, mindestens einer; `span` = so weit vor dem Ende beginnen */
function lastDays(rule: Recurrence, start: string, span: number): string[] {
  for (let back = span; ; back *= 4) {
    const from = addDays(rule.until!, -back);
    const days = daysOf(rule, start, from, Infinity);
    if (days.length || from <= start) return days.length ? days : [start];
  }
}

/** Um einen ganzen Takt verschoben (alle 2 Wochen um 14 Tage): dieselben Tage, nur am Anfang fehlte oder käme einer dazu */
function sameRhythm(rule: Recurrence, start: string, next: Recurrence, first: string): boolean {
  const plain = (r: Recurrence, from: string): Recurrence => {
    const monthly = r.freq === 'MONTHLY' || r.freq === 'YEARLY';
    return { ...r, until: null, byMonthDay: monthly ? (r.byMonthDay ?? toDate(from).getDate()) : null };
  };
  const [a, b] = [plain(rule, start), plain(next, first)];
  if (formatRecurrence(a) !== formatRecurrence(b)) return false;
  return first >= start ? daysOf(a, start, first, 1)[0] === first : daysOf(b, first, start, 1)[0] === start;
}

/**
 * Ganze Serie verschieben. `from` = der gezogene Tag der Serie. Bei mehreren Wochentagen wandert nur der gezogene
 * („Mo, Mi“, Mittwoch auf Donnerstag: „Mo, Do“). null = lässt sich so nicht als Serie ausdrücken oder ergäbe keinen
 * Unterschied; dann bietet die Oberfläche nur „Nur diesen Termin“ an.
 */
export function movedSeries(series: EventInput, from: string, to: MoveTo): EventInput | null {
  const rule = parseRecurrence(series.recurrence);
  if (!rule) return null;
  if (!to.days) return moved(series, to);
  const start = series.starts_on;
  const target = addDays(from, to.days);
  const shifted = (day: string) => addDays(day, to.days);
  let first = shifted(start);
  let next: Recurrence = { ...rule, until: null };
  let until = rule.until;

  if (rule.freq === 'DAILY') {
    if (rule.interval === 1) return null;
    if (until) until = shifted(lastDays(rule, start, rule.interval).at(-1)!);
  } else if (rule.freq === 'WEEKLY') {
    const [old, now] = [weekdayOf(from), weekdayOf(target)];
    if (old === now && rule.interval === 1) return null;
    if (rule.byDay.length < 2) {
      next.byDay = rule.byDay.length ? [now] : [];
      if (until) until = shifted(lastDays(rule, start, 7 * rule.interval).at(-1)!);
    } else {
      if (rule.byDay.includes(now) || (rule.interval > 1 && weekStart(from) !== weekStart(target))) return null;
      const move = (day: string) => (weekdayOf(day) === old ? shifted(day) : day);
      next.byDay = rule.byDay.map((day) => (day === old ? now : day));
      first = daysOf(rule, start, start, 7).map(move).sort()[0]!;
      // Kommen am Anfang und am Ende genau die verschobenen Tage heraus, keiner mehr und keiner weniger?
      const head = (r: Recurrence, since: string) => daysOf(r, since, since, 60);
      const tail = (r: Recurrence, since: string) => lastDays(r, since, 210 * rule.interval);
      const end = until ? tail(rule, start).map(move).sort().slice(-15) : null;
      if (end) until = end.at(-1)!;
      const result = { ...next, until };
      if (head(rule, start).map(move).sort().slice(0, 15).join() !== head(result, first).slice(0, 15).join()) return null;
      if (end && tail(result, first).slice(-15).join() !== end.join()) return null;
    }
  } else {
    const wanted = toDate(target).getDate();
    const months = differenceInCalendarMonths(toDate(target), toDate(from));
    const place = (day: string) => {
      const month = addMonths(startOfMonth(toDate(day)), months);
      return toDay(setDate(month, Math.min(wanted, getDaysInMonth(month))));
    };
    first = place(start);
    next.byMonthDay = wanted;
    if (until) until = place(lastDays(rule, start, 31 * rule.interval * (rule.freq === 'YEARLY' ? 12 : 1)).at(-1)!);
  }
  if (sameRhythm(rule, start, next, first)) return null;
  if (!isEventDay(first) || (until && !isEventDay(until))) return null;
  next = { ...next, until };
  const days = daysBetween(start, first);
  return { ...moved(series, { days, time: to.time }), recurrence: formatRecurrence(next) };
}

type Table = 'calendar_events' | 'calendar_event_changes';
type Row = Record<string, unknown> & { id: string; deleted_at: string | null };

/** Stand vor und nach dem Verschieben, je geänderter Zeile */
export type MoveUndo = {
  rows: { table: Table; id: string; before: Row | undefined; after: Row }[];
  /** Ganze Serie: alle danach gültigen einzelnen Änderungen. null = nur ein Termin oder Tag */
  singles: Row[] | null;
};

/** Gehört zusammen: nur alles auf einmal zurücksetzen, sonst stimmt die Dauer nicht */
const WHEN = ['starts_on', 'start_time', 'ends_on', 'end_time', 'recurrence'];
const CONTENT = [...WHEN, 'title', 'location', 'notes', 'color', 'participants', 'cancelled'];

const pick = (row: Row, keys: string[]) => Object.fromEntries(keys.filter((key) => key in row).map((key) => [key, row[key]]));

/** Vom Server kommt „18:30:00“ statt „18:30“ */
const plain = (key: string, value: unknown) => (key.endsWith('_time') && typeof value === 'string' ? value.slice(0, 5) : Array.isArray(value) ? [...value].sort().join() : (value ?? null));

function unchanged(now: Row | undefined, then: Row | undefined, keys: string[]): boolean {
  const [a, b] = [now?.deleted_at ? undefined : now, then?.deleted_at ? undefined : then];
  if (!a || !b) return a === b;
  return [...keys, 'visibility'].every((key) => plain(key, a[key]) === plain(key, b[key]));
}

const singlesOf = async (db: HomebaseDB, eventId: string) => (await db.rows('calendar_event_changes').where('event_id').equals(eventId).toArray()) as unknown as Row[];

/**
 * Speichert das Verschieben. Nimmt dieselben Wege wie das Formular (updateDay, updateEvent), also auch deren Schutz vor
 * gleichzeitigen Änderungen. `all`: Ergebnis von movedSeries, sonst nur dieser Termin bzw. Tag.
 * null = Es gab nichts zu ändern.
 */
export function moveEvent(db: HomebaseDB, ctx: CalendarContext, item: Occurrence, to: MoveTo, all: EventInput | null, now = new Date()): Promise<MoveUndo | null> {
  const { event } = item;
  return inTransaction(db, async () => {
    const read = async () => ({
      calendar_events: [(await db.rows('calendar_events').get(event.id)) as unknown as Row],
      calendar_event_changes: await singlesOf(db, event.id),
    });
    const before = await read();
    if (item.isSeries && !all) await updateDay(db, ctx, event.id, item.originalOn, moved(contentOf(item), to), now, contentOf(item));
    else {
      const base = seriesInput(event);
      await updateEvent(db, ctx, event.id, all ?? moved(base, to), now, base);
    }
    const after = await read();
    const rows: MoveUndo['rows'] = [];
    for (const table of ['calendar_events', 'calendar_event_changes'] as const) {
      for (const row of after[table]) {
        const old = before[table].find((r) => r?.id === row.id);
        if (!unchanged(row, old, CONTENT)) rows.push({ table, id: row.id, before: old, after: row });
      }
    }
    return rows.length ? { rows, singles: all ? after.calendar_event_changes.filter((row) => !row.deleted_at) : null } : null;
  });
}

/**
 * Stellt genau den Stand vor dem Verschieben her. Hat inzwischen jemand (auch man selbst) den Zeitpunkt oder einzelne Tage
 * weiter geändert, bleibt alles, wie es ist, und es kommt eine Meldung: lieber kein „Rückgängig“ als ein verlorener Stand.
 */
export function undoMove(db: HomebaseDB, ctx: CalendarContext, eventId: string, undo: MoveUndo, now = new Date()): Promise<void> {
  return inTransaction(db, async () => {
    // Inzwischen gelöscht oder privat gestellt: nichts wiederbeleben
    await openEvent(db, ctx, eventId);
    const changedSince = () => new AppError('calendar.move.undoLate');
    if (undo.singles) {
      const current = (await singlesOf(db, eventId)).filter((row) => !row.deleted_at);
      if (current.length !== undo.singles.length) throw changedSince();
      for (const row of undo.singles) if (!unchanged(current.find((r) => r.id === row.id), row, CONTENT)) throw changedSince();
    }
    for (const { table, id, before, after } of undo.rows) {
      const current = (await db.rows(table).get(id)) as unknown as Row | undefined;
      // Verschieben ändert bei bestehenden Zeilen nur den Zeitpunkt: Ein neuer Titel darf bleiben
      const onlyWhen = before && !before.deleted_at && !after.deleted_at;
      if (!current || !unchanged(current, after, onlyWhen ? [...WHEN, 'cancelled'] : CONTENT)) throw changedSince();
      const patch = !before ? { deleted_at: now.toISOString() } : pick(before, onlyWhen ? WHEN : [...CONTENT, 'deleted_at']);
      const row = { ...current, ...patch };
      if (table === 'calendar_events') eventWriteSchema.parse(row);
      else changeWriteSchema.parse(row);
      await updateRow(db, table, id, patch, now);
    }
  });
}

const contentOf = (item: Occurrence): DayContent => ({
  title: item.title,
  starts_on: item.starts_on,
  start_time: item.start_time,
  ends_on: item.ends_on,
  end_time: item.end_time,
  location: item.location,
  notes: item.notes,
  color: item.color,
  participants: item.participants,
});

/** Der ganze Termin (bei Serien mit seinem ersten Tag) in der Schreibweise des Formulars */
export const seriesInput = (event: EventRow): EventInput => ({
  ...plannedDay(event, event.starts_on),
  recurrence: event.recurrence,
  reminder_minutes: event.reminder_minutes ?? null,
  visibility: event.visibility,
});

/** Weicht dieser Tag schon zeitlich von seiner Serie ab? Dann kann nur er allein weiterwandern. */
export function isDetached(item: Occurrence): boolean {
  const plan = plannedDay(item.event, item.originalOn);
  return item.changed && (['starts_on', 'start_time', 'ends_on', 'end_time'] as const).some((key) => plan[key] !== item[key]);
}
