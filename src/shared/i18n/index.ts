import { de, type TextKey } from './de';

export type { TextKey };

/** Sprache und Formate der App. Später umschaltbar, jetzt fest Deutsch. */
export const LOCALE = 'de-DE';
export const CURRENCY = 'EUR';

/**
 * Holt einen Text und ersetzt Platzhalter: t('settings.about.version', { version: '0.1.0' }).
 * Unbekannte Platzhalter bleiben sichtbar stehen, damit Fehler auffallen.
 */
export function t(key: TextKey, vars?: Record<string, string | number>): string {
  const text: string = de[key];
  if (!vars) return text;
  return text.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in vars ? String(vars[name]) : match,
  );
}
