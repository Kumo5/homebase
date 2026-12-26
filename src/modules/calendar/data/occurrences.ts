import { v5 } from 'uuid';
import { HOMEBASE_ID_NAMESPACE } from '@/shared/household/ids';
import { addDays, daysBetween, MAX_DAY } from '@/shared/lib/days';
import { nextOccurrence, parseRecurrence } from '@/shared/recurrence/recurrence';
import { isEventDay, MIN_EVENT_DAY, type ChangeRow, type EventRow } from './tables';

/** Feste ID: Ändern zwei Geräte offline denselben Tag einer Serie, entsteht trotzdem nur eine Zeile. */
export function changeId(eventId: string, originalOn: string): string {
  return v5(`${eventId.toLowerCase()}:day:${originalOn}`, HOMEBASE_ID_NAMESPACE);
}

/** Was an einem Termin zu sehen ist; bei Serien kann es an einzelnen Tagen abweichen */
export type DayContent = Pick<
  EventRow,
  'title' | 'starts_on' | 'start_time' | 'ends_on' | 'end_time' | 'location' | 'notes' | 'color' | 'participants'
>;

/** Ein Termin an einem bestimmten Tag */
export type Occurrence = DayContent & {
  /** eindeutig je Termin und Tag */
  key: string;
  event: EventRow;
  /** Tag der Serie, zu dem er gehört (auch wenn er verschoben wurde); bei einmaligen der Beginn */
  originalOn: string;
  isSeries: boolean;
  /** an diesem Tag anders als in der Serie */
  changed: boolean;
};

export type CalendarRows = {
  events: readonly EventRow[];
  changes: ReadonlyMap<string, readonly ChangeRow[]>;
  /** Personenfilter; gilt je Tag, weil einzelne Tage einer Serie andere Teilnehmende haben können */
  keep?: (item: Pick<Occurrence, 'participants' | 'event'>) => boolean;
};

/** Sichtbare Termine. Fremdes Privates kommt nie vom Server; der Filter hier ist nur die zweite Sicherung. */
export function calendarRows(events: readonly EventRow[], changes: readonly ChangeRow[], userId: string): CalendarRows {
  const byEvent = new Map<string, ChangeRow[]>();
  for (const change of changes) {
    if (change.deleted_at) continue;
    const list = byEvent.get(change.event_id);
    if (list) list.push(change);
    else byEvent.set(change.event_id, [change]);
  }
  return {
    events: events.filter(
      (e) => !e.deleted_at && !e.moved_to_private && (e.visibility === 'household' || e.created_by === userId),
    ),
    changes: byEvent,
  };
}

const hhmm = (time: string | null) => time?.slice(0, 5) ?? null;

/** Der Termin, wie ihn die Serie für diesen Tag vorsieht */
export function plannedDay(event: EventRow, day: string): DayContent {
  return {
    title: event.title,
    starts_on: day,
    start_time: hhmm(event.start_time),
    ends_on: addDays(day, daysBetween(event.starts_on, event.ends_on)),
    end_time: hhmm(event.end_time),
    location: event.location,
    notes: event.notes,
    color: event.color,
    participants: event.participants,
  };
}

/** Inhalt eines einzeln geänderten Tages; null = nur abgesagt, ohne eigenen Inhalt */
export function changedDay(change: ChangeRow): DayContent | null {
  if (!change.title || !change.starts_on || !change.ends_on) return null;
  return {
    title: change.title,
    starts_on: change.starts_on,
    start_time: hhmm(change.start_time),
    ends_on: change.ends_on,
    end_time: hhmm(change.end_time),
    location: change.location,
    notes: change.notes,
    color: change.color,
    participants: change.participants,
  };
}

/** Findet der Termin nach seinem Rhythmus an diesem Tag statt? (Einzelne Absagen zählen hier nicht.) */
export function isPlanned(event: Pick<EventRow, 'starts_on' | 'recurrence'>, day: string): boolean {
  const rule = parseRecurrence(event.recurrence);
  if (day === event.starts_on) return true;
  return Boolean(rule) && day > event.starts_on && nextOccurrence(rule!, event.starts_on, addDays(day, -1)) === day;
}

function occurrence(event: EventRow, originalOn: string, content: DayContent, changed: boolean): Occurrence {
  return { ...content, key: `${event.id}:${originalOn}`, event, originalOn, isSeries: Boolean(event.recurrence), changed };
}

/** Alle Tage eines Termins, die [from, to] berühren */
function occurrencesOf(event: EventRow, changes: readonly ChangeRow[], from: string, to: string): Occurrence[] {
  const rule = parseRecurrence(event.recurrence);
  if (!rule) {
    if (event.starts_on > to || event.ends_on < from) return [];
    return [occurrence(event, event.starts_on, plannedDay(event, event.starts_on), false)];
  }
  const result: Occurrence[] = [];
  const replaced = new Set<string>();
  // Geänderte Tage zuerst: Sie können in den Zeitraum hinein oder aus ihm heraus verschoben sein
  for (const change of changes) {
    replaced.add(change.original_on);
    const content = change.cancelled ? null : changedDay(change);
    // Passt der Tag nicht mehr zum Rhythmus, zählt die Änderung nicht
    if (!content || content.starts_on > to || content.ends_on < from || !isPlanned(event, change.original_on)) continue;
    result.push(occurrence(event, change.original_on, content, true));
  }
  // Mehrtägige, die schon laufen, gehören dazu
  const first = addDays(from, -daysBetween(event.starts_on, event.ends_on));
  let day: string | null =
    event.starts_on >= first ? event.starts_on : nextOccurrence(rule, event.starts_on, addDays(first, -1));
  while (day && day <= to) {
    if (!replaced.has(day)) result.push(occurrence(event, day, plannedDay(event, day), false));
    day = nextOccurrence(rule, event.starts_on, day);
  }
  return result;
}

/** Ganztägiges zuerst, dann nach Uhrzeit, dann nach Titel */
function compare(a: Occurrence, b: Occurrence): number {
  return (
    a.starts_on.localeCompare(b.starts_on) ||
    (a.start_time ?? '').localeCompare(b.start_time ?? '') ||
    a.title.localeCompare(b.title, 'de') ||
    a.key.localeCompare(b.key)
  );
}

export function occurrencesIn(rows: CalendarRows, from: string, to: string): Occurrence[] {
  const { keep } = rows;
  // Passt die Serie selbst nicht, zählen nur ihre geänderten Tage: Sonst suchte laterEnd sie vergeblich bis 2200 ab
  const events = keep
    ? rows.events.filter(
        (event) =>
          keep({ participants: event.participants, event }) ||
          rows.changes.get(event.id)?.some((c) => c.starts_on && c.ends_on && c.starts_on <= to && c.ends_on >= from && keep({ participants: c.participants, event })),
      )
    : rows.events;
  const all = events.flatMap((e) => occurrencesOf(e, rows.changes.get(e.id) ?? [], from, to));
  return (keep ? all.filter(keep) : all).sort(compare);
}

/** Ein bestimmter Tag eines Termins; undefined = gelöscht, abgesagt oder nicht mehr im Rhythmus */
export function findOccurrence(rows: CalendarRows, eventId: string, originalOn: string): Occurrence | undefined {
  const event = rows.events.find((e) => e.id === eventId);
  if (!event) return undefined;
  if (!event.recurrence) return occurrence(event, event.starts_on, plannedDay(event, event.starts_on), false);
  if (!isEventDay(originalOn) || !isPlanned(event, originalOn)) return undefined;
  const change = rows.changes.get(eventId)?.find((c) => c.original_on === originalOn);
  if (!change) return occurrence(event, originalOn, plannedDay(event, originalOn), false);
  const content = change.cancelled ? null : changedDay(change);
  return content ? occurrence(event, originalOn, content, true) : undefined;
}

/** Abgesagte Tage einer Serie, die noch zum Rhythmus passen, frühester zuerst */
export function cancelledDays(rows: CalendarRows, event: EventRow): string[] {
  return (rows.changes.get(event.id) ?? [])
    .filter((c) => c.cancelled && isPlanned(event, c.original_on))
    .map((c) => c.original_on)
    .sort();
}

/** Hat die Serie einzeln geänderte oder abgesagte Tage, die ein neuer Rhythmus zurücksetzen würde? */
export function hasSingleChanges(rows: CalendarRows, event: EventRow): boolean {
  return (rows.changes.get(event.id) ?? []).some((c) => isPlanned(event, c.original_on));
}

/** Letzter Tag, an dem er zu sehen ist: Endet er um Mitternacht, gehört der neue Tag nicht mehr dazu */
export function lastShownDay(item: Pick<DayContent, 'starts_on' | 'ends_on' | 'end_time'>): string {
  return item.end_time === '00:00' && item.ends_on > item.starts_on ? addDays(item.ends_on, -1) : item.ends_on;
}

export type AgendaDay = { day: string; items: Occurrence[] };

/** Agenda: Jeder Termin steht einmal, an seinem ersten Tag. Läuft er schon, steht er am Anfang der Agenda. */
export function agenda(rows: CalendarRows, from: string, to: string): AgendaDay[] {
  const days = new Map<string, Occurrence[]>();
  for (const item of occurrencesIn(rows, from, to)) {
    if (lastShownDay(item) < from) continue;
    const day = item.starts_on < from ? from : item.starts_on;
    days.set(day, [...(days.get(day) ?? []), item]);
  }
  return [...days].map(([day, items]) => ({ day, items })).sort((a, b) => a.day.localeCompare(b.day));
}

export const STEP_DAYS = 92;

/** Bis wohin die Agenda reichen muss, um mindestens den nächsten Termin nach `to` zu zeigen; null = es kommt keiner mehr */
export function laterEnd(rows: CalendarRows, to: string): string | null {
  for (let span = STEP_DAYS, from = addDays(to, 1); from <= MAX_DAY; span *= 2) {
    const until = addDays(from, span);
    // Nur ein Stück ab dem gefundenen: Sonst kämen bei weit entfernten Serien Tausende Tage auf einmal
    const next = occurrencesIn(rows, from, until).find((o) => o.starts_on >= from);
    if (next) return addDays(next.starts_on, STEP_DAYS);
    from = addDays(until, 1);
  }
  return null;
}

/** Ab wann die Agenda beginnen muss, um mindestens den letzten Termin vor `from` zu zeigen; null = davor war nichts */
export function earlierStart(rows: CalendarRows, from: string): string | null {
  for (let span = STEP_DAYS, to = addDays(from, -1); to >= MIN_EVENT_DAY; span *= 2) {
    const since = addDays(to, -span);
    const ends = occurrencesIn(rows, since, to).map(lastShownDay).filter((day) => day < from);
    if (ends.length) return addDays(ends.reduce((a, b) => (a > b ? a : b)), -STEP_DAYS);
    to = addDays(since, -1);
  }
  return null;
}

/**
 * Der nächste Tag eines Termins ab heute (auch wenn er gerade läuft), sonst sein letzter; null = alle Tage abgesagt.
 * `fits` überspringt Tage einer Serie.
 */
export function nearestOccurrence(rows: CalendarRows, event: EventRow, today: string, fits: (o: Occurrence) => boolean = () => true): Occurrence | null {
  if (!event.recurrence) return occurrence(event, event.starts_on, plannedDay(event, event.starts_on), false);
  const single: CalendarRows = { events: [event], changes: rows.changes };
  for (let span = STEP_DAYS, from = today; from <= MAX_DAY; span *= 2) {
    const next = occurrencesIn(single, from, addDays(from, span)).find((o) => lastShownDay(o) >= today && fits(o));
    if (next) return next;
    from = addDays(from, span + 1);
  }
  for (let span = STEP_DAYS, to = addDays(today, -1); to >= MIN_EVENT_DAY; span *= 2) {
    const last = occurrencesIn(single, addDays(to, -span), to).filter(fits).at(-1);
    if (last) return last;
    to = addDays(to, -span - 1);
  }
  return null;
}

/** Kachel „Heute und morgen“, mit dem Tag, unter dem der Termin steht */
export function tileDays(rows: CalendarRows, today: string): { day: string; item: Occurrence }[] {
  return agenda(rows, today, addDays(today, 1)).flatMap(({ day, items }) => items.map((item) => ({ day, item })));
}

/** Zahl am Symbol und Karte „Heute“: Ganztägiges zuerst, dann nach Uhrzeit; was gestern begonnen hat, zählt ab Mitternacht */
export function todaysEvents(rows: CalendarRows, today: string): Occurrence[] {
  const from = (o: Occurrence) => (o.start_time ? (o.starts_on < today ? '00:00' : o.start_time) : '');
  return agenda(rows, today, today)
    .flatMap((d) => d.items)
    .sort((a, b) => from(a).localeCompare(from(b)) || a.title.localeCompare(b.title, 'de'));
}

/**
 * Ab wann ein heutiger Termin vorbei ist („14:00“); null = den ganzen Tag zeigen (ganztägig oder geht morgen weiter).
 * Ohne Ende zählt er eine Stunde.
 */
export function overAt(item: Pick<DayContent, 'starts_on' | 'start_time' | 'ends_on' | 'end_time'>, today: string): string | null {
  if (lastShownDay(item) > today || item.end_time === '00:00') return null;
  if (item.end_time && (item.starts_on < today || item.end_time !== item.start_time)) return item.end_time;
  if (!item.start_time || item.starts_on < today) return null;
  const hour = Number(item.start_time.slice(0, 2)) + 1;
  return hour > 23 ? null : `${String(hour).padStart(2, '0')}${item.start_time.slice(2)}`;
}

/** Widget: die nächsten Termine bis `to`, ohne heute schon Beendetes (`time` = „14:30“); jeder nur an seinem ersten Tag */
export function nextEvents(rows: CalendarRows, today: string, to: string, time: string): { day: string; item: Occurrence }[] {
  const seen = new Set<string>();
  return agenda(rows, today, to)
    .flatMap(({ day, items }) => items.map((item) => ({ day, item })))
    .filter(({ item }) => {
      const over = overAt(item, today);
      if (seen.has(item.key) || (over && item.starts_on <= today && over <= time)) return false;
      seen.add(item.key);
      return true;
    });
}
