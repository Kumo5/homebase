import { describe, expect, it } from 'vitest';
import { formatCents, formatNumber, formatShortDate, formatLongDate, partOfDay } from './format';
import { t } from './index';

// Intl setzt bei Euro ein geschütztes Leerzeichen (U+00A0) vor das €-Zeichen.
const nbsp = (s: string) => s.replace(/ /g, ' ');

describe('Formatierung de-DE', () => {
  it('formatiert Cent als Euro mit Komma und Tausenderpunkt', () => {
    expect(nbsp(formatCents(123450))).toBe('1.234,50 €');
    expect(nbsp(formatCents(5))).toBe('0,05 €');
    expect(nbsp(formatCents(-1999))).toBe('-19,99 €');
  });

  it('formatiert Zahlen mit Dezimalkomma', () => {
    expect(formatNumber(1.5)).toBe('1,5');
    expect(formatNumber(2000)).toBe('2.000');
    expect(formatNumber(0.3333)).toBe('0,33');
  });

  it('formatiert Datum', () => {
    const d = new Date(2026, 11, 11, 9, 0);
    expect(formatShortDate(d)).toBe('11.12.2026');
    expect(formatLongDate(d)).toBe('Freitag, 11. Dezember');
  });

  it('erkennt die Tageszeit', () => {
    expect(partOfDay(new Date(2026, 0, 1, 7))).toBe('morning');
    expect(partOfDay(new Date(2026, 0, 1, 13))).toBe('day');
    expect(partOfDay(new Date(2026, 0, 1, 21))).toBe('evening');
    expect(partOfDay(new Date(2026, 0, 1, 2))).toBe('evening');
  });
});

describe('Texte', () => {
  it('ersetzt Platzhalter', () => {
    expect(t('settings.about.version', { version: '1.2.3' })).toBe('Version 1.2.3');
  });

  it('lässt fehlende Platzhalter sichtbar stehen', () => {
    expect(t('settings.about.version', {})).toBe('Version {version}');
  });
});
