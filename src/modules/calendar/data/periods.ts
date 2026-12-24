import { addMonths, startOfISOWeek } from 'date-fns';
import { addDays, daysBetween, MAX_DAY, toDate, toDay } from '@/shared/lib/days';
import { lastShownDay, occurrencesIn, type CalendarRows, type Occurrence } from './occurrences';
import { MIN_EVENT_DAY } from './tables';

/** Ansichten des Kalenders, so stehen sie auch in der Adresse (?ansicht=…) */
export const CALENDAR_VIEWS = ['tag', 'woche', 'monat', 'jahr', 'agenda'] as const;
export type CalendarView = (typeof CALENDAR_VIEWS)[number];

export const isView = (value: unknown): value is CalendarView => CALENDAR_VIEWS.some((v) => v === value);

const clamp = (day: string) => (day < MIN_EVENT_DAY ? MIN_EVENT_DAY : day > MAX_DAY ? MAX_DAY : day);

export function daysFrom(from: string, count: number): string[] {
  return Array.from({ length: count }, (_, i) => addDays(from, i));
}

export const weekStart = (day: string) => toDay(startOfISOWeek(toDate(day)));
export const monthStart = (day: string) => `${day.slice(0, 7)}-01`;
const monthEnd = (day: string) => addDays(toDay(addMonths(toDate(monthStart(day)), 1)), -1);

/** Die sieben Tage der Woche, Montag zuerst */
export const weekDays = (day: string) => daysFrom(weekStart(day), 7);

/** Volle Wochen, die den Monat enthalten (4 bis 6 Zeilen) */
export function monthGrid(day: string): string[] {
  const from = weekStart(monthStart(day));
  return daysFrom(from, daysBetween(from, weekStart(monthEnd(day))) + 7);
}

/** Erste Tage der zwölf Monate */
export const yearMonths = (day: string) => Array.from({ length: 12 }, (_, i) => `${day.slice(0, 4)}-${String(i + 1).padStart(2, '0')}-01`);

/** Gezeigter Zeitraum; die Agenda bestimmt ihren selbst */
export function periodOf(view: Exclude<CalendarView, 'agenda'>, day: string): { from: string; to: string } {
  if (view === 'tag') return { from: day, to: day };
  if (view === 'woche') return { from: weekStart(day), to: addDays(weekStart(day), 6) };
  if (view === 'monat') return { from: monthStart(day), to: monthEnd(day) };
  return { from: `${day.slice(0, 4)}-01-01`, to: `${day.slice(0, 4)}-12-31` };
}

/** Einen Zeitraum vor oder zurück; der Tag bleibt derselbe, in kürzeren Monaten der letzte */
export function shift(view: Exclude<CalendarView, 'agenda'>, day: string, step: 1 | -1): string {
  if (view === 'tag') return clamp(addDays(day, step));
  if (view === 'woche') return clamp(addDays(day, 7 * step));
  return clamp(toDay(addMonths(toDate(day), (view === 'monat' ? 1 : 12) * step)));
}

/** Je Tag alles, was dann stattfindet; Mehrtägiges steht an jedem seiner Tage */
export function eventsByDay(rows: CalendarRows, from: string, to: string): ReadonlyMap<string, Occurrence[]> {
  const days = new Map<string, Occurrence[]>();
  for (const item of occurrencesIn(rows, from, to)) {
    const last = lastShownDay(item);
    for (let day = item.starts_on < from ? from : item.starts_on; day <= last && day <= to; day = addDays(day, 1)) {
      const list = days.get(day);
      if (list) list.push(item);
      else days.set(day, [item]);
    }
  }
  return days;
}

const DAY_MINUTES = 24 * 60;
/** So lang ist ein Kästchen mindestens (44 px bei 48 px je Stunde), damit man es gut trifft */
export const MIN_BLOCK_MINUTES = 55;

const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

/** Ein Kästchen in der Zeitleiste; Gleichzeitiges teilt sich die Breite */
export type Block = { item: Occurrence; start: number; end: number; column: number; columns: number };

/** Teilt einen Tag auf: oben, was den ganzen Tag gilt, darunter die Zeitleiste. `least` = Mindestlänge, wenn sie gestreckt ist */
export function dayLayout(items: readonly Occurrence[], day: string, least = MIN_BLOCK_MINUTES): { allDay: Occurrence[]; blocks: Block[] } {
  const allDay: Occurrence[] = [];
  const timed: Omit<Block, 'column' | 'columns'>[] = [];
  for (const item of items) {
    const begins = item.starts_on === day;
    const last = lastShownDay(item) === day;
    // Ganztägig, oder läuft den ganzen Tag durch (auch bis 24 Uhr), oder läuft aus, ohne dass eine Uhrzeit bekannt ist
    if (!item.start_time || (!begins && (!last || item.ends_on > day || !item.end_time))) {
      allDay.push(item);
      continue;
    }
    const wanted = begins ? minutes(item.start_time) : 0;
    const until = !last || item.ends_on > day ? DAY_MINUTES : item.end_time ? minutes(item.end_time) : wanted;
    const start = Math.min(wanted, DAY_MINUTES - least);
    timed.push({ item, start, end: Math.max(until, start + least) });
  }
  timed.sort((a, b) => a.start - b.start || b.end - a.end || a.item.key.localeCompare(b.item.key));

  const blocks: Block[] = [];
  let group: Block[] = [];
  let columnEnds: number[] = [];
  const close = () => {
    for (const block of group) block.columns = columnEnds.length;
    blocks.push(...group);
    group = [];
    columnEnds = [];
  };
  for (const entry of timed) {
    if (group.length && columnEnds.every((end) => end <= entry.start)) close();
    const free = columnEnds.findIndex((end) => end <= entry.start);
    const column = free < 0 ? columnEnds.length : free;
    columnEnds[column] = entry.end;
    group.push({ ...entry, column, columns: 1 });
  }
  close();
  return { allDay, blocks };
}

/** Wohin die Zeitleiste beim Öffnen rollt: heute kurz vor jetzt, sonst kurz vor den ersten Termin, sonst 7 Uhr */
export function firstHour(blocks: readonly Block[], now: Date | null): number {
  const hour = now ? now.getHours() : blocks.length ? Math.floor(Math.min(...blocks.map((b) => b.start)) / 60) : 8;
  return Math.max(0, hour - 1);
}

const VIEW_KEY = 'homebase.calendar.view';

/** Zuletzt gewählte Ansicht, je Gerät; beim ersten Mal am Handy die Agenda, sonst der Monat */
export function lastView(wide: boolean): CalendarView {
  try {
    const stored = localStorage.getItem(VIEW_KEY);
    if (isView(stored)) return stored;
  } catch {
    // privater Modus: Startwert
  }
  return wide ? 'monat' : 'agenda';
}

export function rememberView(view: CalendarView): void {
  try {
    localStorage.setItem(VIEW_KEY, view);
  } catch {
    // privater Modus: gilt dann nur, solange die Seite offen ist
  }
}
