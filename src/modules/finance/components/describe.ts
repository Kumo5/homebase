import { LOCALE, t } from '@/shared/i18n';
import { formatCents } from '@/shared/i18n/format';
import { daysBetween, toDate } from '@/shared/lib/days';
import type { Notice } from '../data/finance';

/** „−766,98 €“ mit echtem Minuszeichen */
export const money = (cents: number): string => formatCents(cents).replace('-', '−');

/** „Dezember“, in anderen Jahren „Januar 2027“ */
export const monthName = (month: string, today: string, withYear = month.slice(0, 4) !== today.slice(0, 4)): string =>
  new Intl.DateTimeFormat(LOCALE, { month: 'long', ...(withYear ? { year: 'numeric' } : {}) }).format(toDate(month));

/** „1. Januar“; liegt es weiter weg, mit Jahr */
export const dayName = (day: string, today: string): string =>
  new Intl.DateTimeFormat(LOCALE, {
    day: 'numeric',
    month: 'long',
    ...(Math.abs(daysBetween(today, day)) > 330 ? { year: 'numeric' } : {}),
  }).format(toDate(day));

export const shortMonth = (day: string): string => new Intl.DateTimeFormat(LOCALE, { month: 'short' }).format(toDate(day)).replace('.', '');

export function noticeText(notice: Notice, today: string, countdown = false): string {
  const text = t(`finance.notice.${notice.type}`, { day: dayName(notice.day, today) });
  if (!countdown) return text;
  if (notice.days === 0) return t('finance.notice.today', { notice: text });
  return notice.days === 1 ? t('finance.notice.oneDay', { notice: text }) : t('finance.notice.days', { notice: text, days: notice.days });
}
