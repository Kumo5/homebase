import { addDays as addDaysTo, differenceInCalendarDays, format, isValid, parseISO, startOfISOWeek } from 'date-fns';
import { LOCALE, t } from '@/shared/i18n';

/**
 * Kalendertage ohne Uhrzeit als „JJJJ-MM-TT“ (so speichert sie auch die Datenbank). Gerechnet wird mit dem lokalen
 * Datum des Geräts, Sommer- und Winterzeit spielen dadurch keine Rolle.
 */
export const MIN_DAY = '2000-01-01';
export const MAX_DAY = '2200-12-31';

export function toDate(day: string): Date {
  return parseISO(day);
}

export function toDay(date: Date): string {
  return format(date, 'yyyy-MM-dd');
}

/** Heutiges lokales Datum */
export function localToday(now = new Date()): string {
  return toDay(now);
}

export function addDays(day: string, amount: number): string {
  return toDay(addDaysTo(toDate(day), amount));
}

/** Montag der Woche, in der `day` liegt */
export function mondayOf(day: string): string {
  return toDay(startOfISOWeek(toDate(day)));
}

/** Tage von `from` bis `day`: morgen = 1, gestern = −1 */
export function daysBetween(from: string, day: string): number {
  return differenceInCalendarDays(toDate(day), toDate(from));
}

/** Echter Kalendertag im erlaubten Bereich? (31. Februar → nein) */
export function isDay(value: unknown): value is string {
  return isDayBetween(value, MIN_DAY, MAX_DAY);
}

export function isDayBetween(value: unknown, min: string, max: string): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && value >= min && value <= max && isValid(parseISO(value));
}

/** „Heute“, „Morgen“, „Gestern“, sonst „Di., 29. Dez.“ (mit Jahr, wenn es ein anderes ist) */
export function dayLabel(day: string, today: string): string {
  const distance = daysBetween(today, day);
  if (distance === 0) return t('day.today');
  if (distance === 1) return t('day.tomorrow');
  if (distance === -1) return t('day.yesterday');
  return new Intl.DateTimeFormat(LOCALE, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    ...(day.slice(0, 4) === today.slice(0, 4) ? {} : { year: 'numeric' }),
  }).format(toDate(day));
}
