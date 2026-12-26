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

/** „Fr, 11. Dezember“, bei wenig Platz „Fr, 11. Dez.“ */
export function formatShortWeekday(date: Date, month: 'long' | 'short'): string {
  // Browser schreiben „Fr., 11. …“; zwei Punkte so dicht hintereinander lesen sich unruhig
  return new Intl.DateTimeFormat(LOCALE, { weekday: 'short', day: 'numeric', month }).format(date).replace('.,', ',');
}

/** „11.12.2026“ */
export function formatShortDate(date: Date): string {
  return new Intl.DateTimeFormat(LOCALE, { day: '2-digit', month: '2-digit', year: 'numeric' }).format(date);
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
