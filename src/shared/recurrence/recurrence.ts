import { addMonths, differenceInCalendarMonths, getDaysInMonth, setDate, startOfISOWeek, startOfMonth } from 'date-fns';
import { t } from '@/shared/i18n';
import { formatShortDate } from '@/shared/i18n/format';
import { addDays, daysBetween, isDay, MAX_DAY, toDate, toDay } from '@/shared/lib/days';

/**
 * Wiederholungen für alle Module (Aufgaben, später Kalender und Verträge): eine Teilmenge von iCal-RRULE als Text,
 * z. B. „FREQ=WEEKLY;INTERVAL=2;BYDAY=TU,FR“. Reihenfolge und Regeln stehen genauso in der Datenbank
 * (supabase/migrations/0016_aufgaben.sql).
 *
 * BYMONTHDAY merkt sich den gewünschten Tag: Eine Aufgabe am 31. fällt im Februar auf den 28., danach wieder auf den 31.
 */
export const FREQUENCIES = ['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'] as const;
export type Frequency = (typeof FREQUENCIES)[number];

/** Montag zuerst */
export const WEEKDAYS = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'] as const;
export type Weekday = (typeof WEEKDAYS)[number];

export const MAX_INTERVAL = 999;

export type Recurrence = {
  freq: Frequency;
  /** alle x Tage/Wochen/Monate/Jahre */
  interval: number;
  /** nur wöchentlich; leer = Wochentag der Fälligkeit */
  byDay: Weekday[];
  /** nur monatlich/jährlich; leer = Tag der Fälligkeit */
  byMonthDay: number | null;
  /** letzter möglicher Tag (einschließlich) */
  until: string | null;
};

const PATTERN =
  /^FREQ=(DAILY|WEEKLY|MONTHLY|YEARLY)(?:;INTERVAL=([1-9][0-9]{0,2}))?(?:;BYDAY=((?:MO|TU|WE|TH|FR|SA|SU)(?:,(?:MO|TU|WE|TH|FR|SA|SU))*))?(?:;BYMONTHDAY=([1-9]|[12][0-9]|3[01]))?(?:;UNTIL=([0-9]{8}))?$/;

/** null = keine gültige Regel */
export function parseRecurrence(text: string | null | undefined): Recurrence | null {
  const match = text ? PATTERN.exec(text) : null;
  if (!match) return null;
  const freq = match[1] as Frequency;
  if (match[3] && freq !== 'WEEKLY') return null;
  if (match[4] && freq !== 'MONTHLY' && freq !== 'YEARLY') return null;
  const until = match[5] ? `${match[5].slice(0, 4)}-${match[5].slice(4, 6)}-${match[5].slice(6)}` : null;
  return {
    freq,
    interval: match[2] ? Number(match[2]) : 1,
    byDay: match[3] ? sortDays(match[3].split(',') as Weekday[]) : [],
    byMonthDay: match[4] ? Number(match[4]) : null,
    until: until && isDay(until) ? until : null,
  };
}

function sortDays(days: readonly Weekday[]): Weekday[] {
  return WEEKDAYS.filter((d) => days.includes(d));
}

export function formatRecurrence(rule: Recurrence): string {
  const parts = [`FREQ=${rule.freq}`];
  if (rule.interval > 1) parts.push(`INTERVAL=${rule.interval}`);
  if (rule.freq === 'WEEKLY' && rule.byDay.length) parts.push(`BYDAY=${sortDays(rule.byDay).join(',')}`);
  if ((rule.freq === 'MONTHLY' || rule.freq === 'YEARLY') && rule.byMonthDay) parts.push(`BYMONTHDAY=${rule.byMonthDay}`);
  if (rule.until) parts.push(`UNTIL=${rule.until.replaceAll('-', '')}`);
  return parts.join(';');
}

export function weekdayOf(day: string): Weekday {
  return WEEKDAYS[(toDate(day).getDay() + 6) % 7]!;
}

/**
 * Nächster Termin nach `after`, gerechnet im Rhythmus der Fälligkeit `dueOn` (nicht ab heute: Müll bleibt dienstags).
 * null = Die Wiederholung ist zu Ende.
 */
export function nextOccurrence(rule: Recurrence, dueOn: string, after: string): string | null {
  const from = after > dueOn ? after : dueOn;
  const next = findNext(rule, dueOn, from);
  if (next > MAX_DAY || (rule.until && next > rule.until)) return null;
  return next;
}

function findNext(rule: Recurrence, dueOn: string, from: string): string {
  if (rule.freq === 'DAILY') {
    const steps = Math.floor(daysBetween(dueOn, from) / rule.interval) + 1;
    return addDays(dueOn, steps * rule.interval);
  }
  if (rule.freq === 'WEEKLY') {
    const days = rule.byDay.length ? sortDays(rule.byDay) : [weekdayOf(dueOn)];
    const firstWeek = toDay(startOfISOWeek(toDate(dueOn)));
    let week = Math.floor(daysBetween(firstWeek, from) / 7 / rule.interval) * rule.interval;
    for (;;) {
      for (const d of days) {
        const candidate = addDays(firstWeek, week * 7 + WEEKDAYS.indexOf(d));
        if (candidate > from) return candidate;
      }
      week += rule.interval;
    }
  }
  const step = rule.freq === 'YEARLY' ? rule.interval * 12 : rule.interval;
  const firstMonth = startOfMonth(toDate(dueOn));
  const wanted = rule.byMonthDay ?? toDate(dueOn).getDate();
  let months = Math.floor(differenceInCalendarMonths(toDate(from), firstMonth) / step) * step;
  for (;;) {
    const month = addMonths(firstMonth, months);
    const candidate = toDay(setDate(month, Math.min(wanted, getDaysInMonth(month))));
    if (candidate > from) return candidate;
    months += step;
  }
}

/** „Jede Woche (Di, Fr)“, „Alle 2 Monate am 31.“, „Täglich bis 31.12.2026“ */
export function describeRecurrence(rule: Recurrence): string {
  let text =
    rule.interval === 1
      ? t(`recurrence.every.${rule.freq}`)
      : t(`recurrence.interval.${rule.freq}`, { count: rule.interval });
  if (rule.freq === 'WEEKLY' && rule.byDay.length) text += ` (${sortDays(rule.byDay).map((d) => t(`weekday.short.${d}`)).join(', ')})`;
  if (rule.freq === 'MONTHLY' && rule.byMonthDay) text += ` ${t('recurrence.onDay', { day: rule.byMonthDay })}`;
  if (rule.until) text += ` ${t('recurrence.until', { date: formatShortDate(toDate(rule.until)) })}`;
  return text;
}
