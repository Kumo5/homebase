import { afterEach, describe, expect, it, vi } from 'vitest';
import { shortWhen } from '../components/describe';
import { newEvent, newEventOn } from './form';
import { agenda, calendarRows, type CalendarRows } from './occurrences';
import { dayLayout, eventsByDay, firstHour, lastView, monthGrid, periodOf, rememberView, shift, weekDays, yearMonths } from './periods';
import type { EventRow } from './tables';

let counter = 0;
const event = (title: string, starts_on: string, start_time: string | null, end_time: string | null = null, ends_on = starts_on, recurrence: string | null = null) =>
  ({
    id: `00000000-0000-4000-8000-${String(++counter).padStart(12, '0')}`,
    title,
    starts_on,
    start_time,
    ends_on,
    end_time,
    recurrence,
    visibility: 'household',
    color: 'blau',
    participants: [],
    deleted_at: null,
  }) as unknown as EventRow;
const rowsOf = (...events: EventRow[]): CalendarRows => calendarRows(events, [], 'ich');
const DAY = '2026-12-24';
const layout = (rows: CalendarRows, day = DAY) => dayLayout(eventsByDay(rows, day, day).get(day) ?? [], day);

describe('Zeiträume', () => {
  it('Woche beginnt am Montag, auch über den Jahreswechsel', () => {
    expect(weekDays('2027-01-01')).toEqual(['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03']);
    expect(periodOf('woche', '2027-01-03').from).toBe('2026-12-28');
  });

  it('Monat: volle Wochen, vier bis sechs Zeilen', () => {
    expect(monthGrid('2027-02-10')).toHaveLength(28);
    expect(monthGrid(DAY)).toHaveLength(35);
    expect(monthGrid('2026-08-05')).toHaveLength(42);
    expect(monthGrid(DAY)[0]).toBe('2026-11-30');
    expect(periodOf('monat', '2028-02-03')).toEqual({ from: '2028-02-01', to: '2028-02-29' });
    expect(yearMonths(DAY)[11]).toBe('2026-12-01');
  });

  it('blättern: kürzere Monate und die Grenzen des Kalenders', () => {
    expect(shift('monat', '2027-01-31', 1)).toBe('2027-02-28');
    expect(shift('jahr', '2028-02-29', 1)).toBe('2029-02-28');
    expect(shift('woche', DAY, -1)).toBe('2026-12-17');
    expect(shift('jahr', '1900-06-01', -1)).toBe('1900-01-01');
    expect(shift('tag', '2200-12-31', 1)).toBe('2200-12-31');
  });
});

describe('Termine je Tag', () => {
  it('Mehrtägiges steht an jedem Tag, Ende um Mitternacht zählt nicht zum neuen Tag', () => {
    const rows = rowsOf(event('Urlaub', '2026-12-23', null, null, '2026-12-26'), event('Party', '2026-12-31', '20:00', '00:00', '2027-01-01'));
    const days = eventsByDay(rows, DAY, '2027-01-02');
    expect([...days.keys()]).toEqual(['2026-12-24', '2026-12-25', '2026-12-26', '2026-12-31']);
    expect(agenda(rows, '2027-01-01', '2027-01-02')).toEqual([]);
    expect(layout(rows, '2026-12-31').blocks).toMatchObject([{ start: 1200, end: 1440 }]);
  });

  it('über Mitternacht: abends bis 24 Uhr, am nächsten Tag ab 0 Uhr', () => {
    const rows = rowsOf(event('Nachtschicht', DAY, '22:00', '06:00', '2026-12-25'));
    expect(layout(rows).blocks).toMatchObject([{ start: 1320, end: 1440 }]);
    expect(layout(rows, '2026-12-25').blocks).toMatchObject([{ start: 0, end: 360 }]);
  });

  it('läuft er den ganzen Tag durch, steht er oben', () => {
    const rows = rowsOf(event('Reise', '2026-12-23', '10:00', '18:00', '2026-12-25'), event('offen', '2026-12-23', '10:00', null, DAY));
    expect(layout(rows)).toMatchObject({ blocks: [] });
    expect(layout(rows).allDay).toHaveLength(2);
  });

  it('läuft er durch und endet um Mitternacht, steht er oben und nennt den letzten sichtbaren Tag', () => {
    const rows = rowsOf(event('Messe', '2026-12-22', '10:00', '00:00', '2026-12-25'));
    expect(layout(rows)).toMatchObject({ blocks: [], allDay: [{ title: 'Messe' }] });
    const item = layout(rows).allDay[0]!;
    expect(shortWhen(item, DAY, DAY)).toBe('bis 00:00 Uhr');
    expect(shortWhen(item, '2026-12-23', '2026-12-20')).toContain('24. Dez.');
  });

  it('Gleichzeitiges steht nebeneinander, Späteres hat wieder die ganze Breite', () => {
    const rows = rowsOf(event('a', DAY, '09:00', '11:00'), event('b', DAY, '09:30', '10:30'), event('c', DAY, '10:30', '12:00'), event('d', DAY, '13:00', '14:00'));
    expect(layout(rows).blocks.map((b) => [b.item.title, b.column, b.columns])).toEqual([
      ['a', 0, 2],
      ['b', 1, 2],
      ['c', 1, 2],
      ['d', 0, 1],
    ]);
  });

  it('Kurzes bleibt antippbar und ragt nie über den Tag hinaus', () => {
    const rows = rowsOf(event('kurz', DAY, '09:00', '09:10'), event('gleich danach', DAY, '09:10', '09:20'), event('spät', DAY, '23:50'));
    const { blocks } = layout(rows);
    expect(blocks.map((b) => b.columns)).toEqual([2, 2, 1]);
    expect(blocks[2]).toMatchObject({ start: 1385, end: 1440 });
    expect(blocks[0]!.end - blocks[0]!.start).toBe(55);
  });

  it('ein Jahr mit täglicher Serie bleibt schnell', () => {
    const rows = rowsOf(event('täglich', '2020-01-01', '08:00', null, '2020-01-01', 'FREQ=DAILY'));
    const before = performance.now();
    expect(eventsByDay(rows, '2026-01-01', '2026-12-31').size).toBe(365);
    expect(performance.now() - before).toBeLessThan(500);
  });
});

describe('Gemerkte Ansicht', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('Startwert je Gerät, danach die zuletzt gewählte; Unbekanntes zählt nicht', () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) });
    expect([lastView(false), lastView(true)]).toEqual(['agenda', 'monat']);
    rememberView('jahr');
    expect(lastView(false)).toBe('jahr');
    store.set([...store.keys()][0]!, 'quatsch');
    expect(lastView(true)).toBe('monat');
  });

  it('gesperrter Speicher stört nicht', () => {
    vi.stubGlobal('localStorage', undefined);
    expect(() => rememberView('tag')).not.toThrow();
    expect(lastView(true)).toBe('monat');
  });
});

it('ausdrücklich gewählter Tag bleibt auch spätabends', () => {
  const late = new Date(2026, 11, 24, 22, 30);
  expect(newEventOn(DAY, DAY, undefined, late)).toMatchObject({ starts_on: DAY, start_time: '23:00', ends_on: '2026-12-25' });
  expect(newEventOn(DAY, '2026-12-27', undefined, late)).toMatchObject({ starts_on: '2026-12-27', start_time: '09:00' });
});

it('Zeitleiste öffnet passend; Tipp auf eine Stunde belegt sie vor', () => {
  expect(firstHour([], new Date(2026, 11, 24, 15, 20))).toBe(14);
  expect(firstHour([], new Date(2026, 11, 24, 0, 20))).toBe(0);
  expect(firstHour([], null)).toBe(7);
  expect(firstHour(layout(rowsOf(event('früh', DAY, '05:30'))).blocks, null)).toBe(4);
  expect(newEvent(DAY, new Date(2026, 11, 24, 23, 0), DAY, 14)).toMatchObject({ starts_on: DAY, start_time: '14:00', end_time: '15:00' });
  expect(newEvent(DAY, new Date(2026, 11, 24, 9, 0), DAY, 23)).toMatchObject({ starts_on: DAY, start_time: '23:00', ends_on: '2026-12-25', end_time: '00:00' });
});
