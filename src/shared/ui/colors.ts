import type { TextKey } from '@/shared/i18n';
import { own } from '@/shared/lib/own';

/**
 * Farben zum Auswählen (Prioritäten im Einkauf, Kategorien der Aufgaben): Namen von Design-Tokens (--prio-…),
 * keine festen Werte. Genau diese Namen erlaubt auch die Datenbank.
 * Tailwind braucht vollständige Klassennamen im Code, deshalb die feste Tabelle.
 */
export const COLOR_NAMES = ['rot', 'orange', 'gelb', 'gruen', 'blau', 'lila', 'grau'] as const;
export type ColorName = (typeof COLOR_NAMES)[number];

export const COLOR_CLASSES: Record<ColorName, { text: string; soft: string; border: string; swatch: string }> = {
  rot: { text: 'text-prio-rot', soft: 'bg-prio-rot/12', border: 'border-l-prio-rot', swatch: 'bg-prio-rot' },
  orange: { text: 'text-prio-orange', soft: 'bg-prio-orange/12', border: 'border-l-prio-orange', swatch: 'bg-prio-orange' },
  gelb: { text: 'text-prio-gelb', soft: 'bg-prio-gelb/14', border: 'border-l-prio-gelb', swatch: 'bg-prio-gelb' },
  gruen: { text: 'text-prio-gruen', soft: 'bg-prio-gruen/12', border: 'border-l-prio-gruen', swatch: 'bg-prio-gruen' },
  blau: { text: 'text-prio-blau', soft: 'bg-prio-blau/12', border: 'border-l-prio-blau', swatch: 'bg-prio-blau' },
  lila: { text: 'text-prio-lila', soft: 'bg-prio-lila/12', border: 'border-l-prio-lila', swatch: 'bg-prio-lila' },
  grau: { text: 'text-prio-grau', soft: 'bg-prio-grau/12', border: 'border-l-prio-grau', swatch: 'bg-prio-grau' },
};

export const COLOR_CHOICES = COLOR_NAMES.map((key) => ({ key, label: `shopping.color.${key}` as TextKey, ...COLOR_CLASSES[key] }));

export function colorClasses(color: string | null | undefined) {
  return own(COLOR_CLASSES, color) ?? COLOR_CLASSES.grau;
}
