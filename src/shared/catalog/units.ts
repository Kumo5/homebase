import { LOCALE } from '@/shared/i18n';

/**
 * Einheiten: feste Liste im Code, keine Tabelle (docs/DATENBANK.md, Abschnitt 5).
 * Gespeichert wird die Kurzform (`value`). Weitere Schreibweisen erkennt die Schnelleingabe (`aliases`).
 * Bewusste Ausnahme von „alle Texte in de.ts“: Der Wert ist zugleich Anzeige und gespeicherter Inhalt
 * (wie ein Name, den die Person tippt). Eigene Anzeigetexte je Sprache erst, wenn es mehrere Sprachen gibt.
 */
export const UNITS = [
  { value: 'Stück', aliases: ['stück', 'stk', 'st', 'x'] },
  { value: 'g', aliases: ['g', 'gr', 'gramm'] },
  { value: 'kg', aliases: ['kg', 'kilo'] },
  { value: 'ml', aliases: ['ml'] },
  { value: 'l', aliases: ['l', 'liter'] },
  { value: 'Packung', aliases: ['packung', 'packungen', 'pck', 'pkg', 'pack', 'päckchen'] },
  { value: 'Dose', aliases: ['dose', 'dosen'] },
  { value: 'Flasche', aliases: ['flasche', 'flaschen', 'fl'] },
  { value: 'Glas', aliases: ['glas', 'gläser'] },
  { value: 'Becher', aliases: ['becher'] },
  { value: 'Beutel', aliases: ['beutel'] },
  { value: 'Bund', aliases: ['bund'] },
  { value: 'Netz', aliases: ['netz'] },
] as const;

export type Unit = (typeof UNITS)[number]['value'];

const BY_ALIAS = new Map<string, Unit>(UNITS.flatMap((u) => u.aliases.map((a) => [a, u.value] as const)));

/** „Liter“ → „l“, „stk“ → „Stück“; unbekannt → null */
export function unitFromText(text: string): Unit | null {
  return BY_ALIAS.get(text.toLocaleLowerCase('de-DE').replace(/\.$/, '')) ?? null;
}

const numberFormat = new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 3 });

/** Menge für die Anzeige: „2 kg“, „1,5 l“, „3“ (ohne Einheit), „Packung“ (ohne Menge) */
export function formatQuantity(quantity: number | null | undefined, unit: string | null | undefined): string {
  const q = quantity != null ? numberFormat.format(quantity) : '';
  if (q && unit === 'Stück') return q;
  return [q, unit ?? ''].filter(Boolean).join(' ');
}
