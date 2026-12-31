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
const PLURAL = new Map<string, string>([
  ...UNITS.flatMap((u) => ('plural' in u ? [[u.value, u.plural] as const] : [])),
  // nur aus Rezepten, nicht in der Auswahl von Einkauf und Vorrat
  ['Portion', 'Portionen'],
  ['Prise', 'Prisen'],
  ['Messerspitze', 'Messerspitzen'],
  ['Zehe', 'Zehen'],
  ['Tasse', 'Tassen'],
  ['Scheibe', 'Scheiben'],
  ['Stange', 'Stangen'],
  ['Zweig', 'Zweige'],
  ['Blatt', 'Blätter'],
  ['Knolle', 'Knollen'],
]);

const SINGULAR = new Map([...PLURAL].map(([one, many]) => [many, one]));
/** Gegenstück zu unitLabel: „Zweige“ → „Zweig“; Unbekanntes bleibt */
export const unitFromLabel = (label: string): string => SINGULAR.get(label) ?? label;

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

/** Art einer Menge: Gewicht, Volumen, Stück oder eine andere Einheit (zählt nur mit sich selbst) */
export type UnitDimension = 'mass' | 'volume' | 'count' | `unit:${string}`;

/** Einheit → Art und Faktor zur Grundeinheit (g bzw. ml; Stück = 1). g↔kg und ml↔l lassen sich umrechnen. */
export function unitBase(unit: string | null | undefined): { dim: UnitDimension; factor: number } {
  switch (unit ?? '') {
    case 'g':
      return { dim: 'mass', factor: 1 };
    case 'kg':
      return { dim: 'mass', factor: 1000 };
    case 'ml':
      return { dim: 'volume', factor: 1 };
    case 'l':
      return { dim: 'volume', factor: 1000 };
    case '':
    case 'Stück':
      return { dim: 'count', factor: 1 };
    default:
      return { dim: `unit:${unit}`, factor: 1 };
  }
}

/** Ist a kleiner als b? (nur bei umrechenbaren Einheiten, sonst null) */
export function compareAmounts(
  a: { quantity: number; unit: string | null | undefined },
  b: { quantity: number; unit: string | null | undefined },
): number | null {
  const x = unitBase(a.unit);
  const y = unitBase(b.unit);
  if (x.dim !== y.dim) return null;
  const diff = a.quantity * x.factor - b.quantity * y.factor;
  return Math.abs(diff) < 1e-9 ? 0 : diff;
}
