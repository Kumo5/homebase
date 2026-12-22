import { describe, expect, it } from 'vitest';
import { describeRecurrence, formatRecurrence, nextOccurrence, parseRecurrence } from './recurrence';

const next = (rule: string, due: string, after = due) => nextOccurrence(parseRecurrence(rule)!, due, after);

describe('Wiederholungen', () => {
  it('liest und schreibt genau die Form, die die Datenbank erlaubt', () => {
    for (const rule of [
      'FREQ=DAILY',
      'FREQ=WEEKLY;INTERVAL=2;BYDAY=TU,FR',
      'FREQ=MONTHLY;BYMONTHDAY=31;UNTIL=20271231',
      'FREQ=YEARLY;INTERVAL=3;BYMONTHDAY=29',
    ]) {
      expect(formatRecurrence(parseRecurrence(rule)!)).toBe(rule);
    }
    for (const bad of ['', 'FREQ=HOURLY', 'FREQ=DAILY;BYDAY=MO', 'FREQ=WEEKLY;BYMONTHDAY=3', 'FREQ=WEEKLY;INTERVAL=0', 'FREQ=WEEKLY;BYDAY=TU;INTERVAL=2']) {
      expect(parseRecurrence(bad)).toBeNull();
    }
  });

  it('täglich und alle x Tage bleiben im Rhythmus, auch nach langer Pause', () => {
    expect(next('FREQ=DAILY', '2026-12-22')).toBe('2026-12-23');
    expect(next('FREQ=DAILY;INTERVAL=3', '2026-12-01', '2026-12-08')).toBe('2026-12-10');
    expect(next('FREQ=DAILY;INTERVAL=3', '2026-12-01', '2026-12-10')).toBe('2026-12-13');
  });

  it('wöchentlich: überfälliger Müll-Dienstag springt auf den nächsten Dienstag nach heute', () => {
    expect(next('FREQ=WEEKLY;BYDAY=TU', '2026-12-01', '2026-12-21')).toBe('2026-12-22');
    expect(next('FREQ=WEEKLY;BYDAY=TU', '2026-12-01', '2026-12-22')).toBe('2026-12-29');
    expect(next('FREQ=WEEKLY', '2026-12-24')).toBe('2026-12-31'); // ohne Wochentag gilt der der Fälligkeit
  });

  it('mehrere Wochentage und alle zwei Wochen', () => {
    expect(next('FREQ=WEEKLY;INTERVAL=2;BYDAY=TU,FR', '2026-12-22')).toBe('2026-12-25');
    expect(next('FREQ=WEEKLY;INTERVAL=2;BYDAY=TU,FR', '2026-12-25')).toBe('2027-01-05');
    expect(next('FREQ=WEEKLY;BYDAY=SU', '2026-12-20', '2026-12-26')).toBe('2026-12-27');
  });

  it('monatlich am 31.: im Februar am letzten Tag, danach wieder am 31.', () => {
    const rule = 'FREQ=MONTHLY;BYMONTHDAY=31';
    expect(next(rule, '2027-01-31')).toBe('2027-02-28');
    expect(next(rule, '2027-02-28')).toBe('2027-03-31');
    expect(next(rule, '2027-03-31')).toBe('2027-04-30');
    expect(next('FREQ=MONTHLY;INTERVAL=3;BYMONTHDAY=15', '2026-01-15', '2026-12-22')).toBe('2027-01-15');
  });

  it('jährlich am 29. Februar kommt im Schaltjahr wieder auf den 29.', () => {
    const rule = 'FREQ=YEARLY;BYMONTHDAY=29';
    expect(next(rule, '2024-02-29')).toBe('2025-02-28');
    expect(next(rule, '2027-02-28')).toBe('2028-02-29');
  });

  it('endet mit UNTIL (einschließlich)', () => {
    expect(next('FREQ=WEEKLY;UNTIL=20261229', '2026-12-22')).toBe('2026-12-29');
    expect(next('FREQ=WEEKLY;UNTIL=20261229', '2026-12-29')).toBeNull();
  });

  it('beschreibt die Regel auf Deutsch', () => {
    const text = (rule: string) => describeRecurrence(parseRecurrence(rule)!);
    expect(text('FREQ=WEEKLY;BYDAY=TU,FR')).toBe('Jede Woche (Di, Fr)');
    expect(text('FREQ=MONTHLY;INTERVAL=2;BYMONTHDAY=31')).toBe('Alle 2 Monate am 31.');
    expect(text('FREQ=DAILY;UNTIL=20261231')).toBe('Täglich bis 31.12.2026');
  });
});
