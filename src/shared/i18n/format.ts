import { CURRENCY, LOCALE } from './index';

/**
 * Formatierung im deutschen Format. Geldbeträge werden überall als ganze Cent gespeichert
 * (keine Rundungsfehler) und erst hier in Euro umgerechnet.
 */

const currencyFormat = new Intl.NumberFormat(LOCALE, { style: 'currency', currency: CURRENCY });

export function formatCents(cents: number): string {
  return currencyFormat.format(cents / 100);
}

export function formatNumber(value: number, maximumFractionDigits = 2): string {
  return new Intl.NumberFormat(LOCALE, { maximumFractionDigits }).format(value);
}

/** „Freitag, 11. Dezember“ */
export function formatLongDate(date: Date): string {
  return new Intl.DateTimeFormat(LOCALE, { weekday: 'long', day: 'numeric', month: 'long' }).format(date);
}

/** „11.12.2026“ */
export function formatShortDate(date: Date): string {
  return new Intl.DateTimeFormat(LOCALE, { day: '2-digit', month: '2-digit', year: 'numeric' }).format(date);
}

/** Tageszeit für die Begrüßung: bis 11 Uhr Morgen, ab 18 Uhr Abend. */
export function partOfDay(date: Date): 'morning' | 'day' | 'evening' {
  const hour = date.getHours();
  if (hour >= 4 && hour < 11) return 'morning';
  if (hour >= 18 || hour < 4) return 'evening';
  return 'day';
}

/** „11.12.2026, 14:05“ */
export function formatDateTime(date: Date): string {
  return new Intl.DateTimeFormat(LOCALE, {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}
