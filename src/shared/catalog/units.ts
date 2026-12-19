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
  { value: 'Packung', plural: 'Packungen', aliases: ['packung', 'packungen', 'pck', 'pkg', 'pack', 'päckchen'] },
  { value: 'Dose', plural: 'Dosen', aliases: ['dose', 'dosen'] },
  { value: 'Flasche', plural: 'Flaschen', aliases: ['flasche', 'flaschen', 'fl'] },
  { value: 'Glas', plural: 'Gläser', aliases: ['glas', 'gläser'] },
  { value: 'Becher', aliases: ['becher'] },
  { value: 'Beutel', aliases: ['beutel'] },
  { value: 'Bund', aliases: ['bund'] },
  { value: 'Netz', plural: 'Netze', aliases: ['netz', 'netze'] },
] as const;

export type Unit = (typeof UNITS)[number]['value'];

const BY_ALIAS = new Map<string, Unit>(UNITS.flatMap((u) => u.aliases.map((a) => [a, u.value] as const)));

/** „Liter“ → „l“, „stk“ → „Stück“; unbekannt → null */
export function unitFromText(text: string): Unit | null {
  return BY_ALIAS.get(text.toLocaleLowerCase('de-DE').replace(/\.$/, '')) ?? null;
}

const numberFormat = new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 3 });

/** Mehrzahl einer Einheit (Wunsch 2026-12-19). Becher, Beutel, Bund und Maße (g, kg, ml, l) bleiben gleich. */
const PLURAL = new Map<string, string>(UNITS.flatMap((u) => ('plural' in u ? [[u.value, u.plural] as const] : [])));

/** Einheit passend zur Menge: genau 1 (und ohne Menge) Einzahl, sonst Mehrzahl („0,5 Packungen“, „2 Dosen“) */
export function unitLabel(unit: string, quantity: number | null | undefined): string {
  return quantity != null && quantity !== 1 ? (PLURAL.get(unit) ?? unit) : unit;
}

/** Menge für die Anzeige: „2 kg“, „1,5 l“, „3 Dosen“, „3“ (ohne Einheit), „Packung“ (ohne Menge) */
export function formatQuantity(quantity: number | null | undefined, unit: string | null | undefined): string {
  const q = quantity != null ? numberFormat.format(quantity) : '';
  if (q && unit === 'Stück') return q;
  return [q, unit ? unitLabel(unit, quantity) : ''].filter(Boolean).join(' ');
}
