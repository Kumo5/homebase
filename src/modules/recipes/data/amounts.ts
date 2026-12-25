import { formatQuantity, unitBase, type UnitDimension } from '@/shared/catalog/units';

/**
 * Mengenregel (docs/VISION.md 6.4, jede Zeile der Tabelle dort ist ein Test). Gerechnet wird nur innerhalb derselben Art:
 * Gewicht, Volumen, Stück, sonst nur gleiche Einheit mit gleicher Einheit. Küchenmaße und Zutaten ohne Menge werden nie
 * gerechnet, weder als Bedarf noch gegen Vorrat oder Liste.
 */

/** Stehen mit ihrer Kurzform in der Datenbank */
export const KITCHEN_UNITS = ['EL', 'TL', 'Prise', 'Messerspitze', 'Zehe', 'Tasse', 'Schuss', 'Handvoll'] as const;
const KITCHEN = new Set<string>(KITCHEN_UNITS);

export type Amount = { quantity: number | null; unit: string | null };
/** In Grundeinheit: g, ml, sonst die Einheit selbst; ohne Einheit = Stück */
export type Measured = { quantity: number; unit: string | null };

type Counted = { dim: UnitDimension; value: number };

/** null = lässt sich nicht rechnen. Küchenmaße müssen vor `unitBase` heraus: Dort würde EL mit EL verrechnet. */
function counted({ quantity, unit }: Amount): Counted | null {
  if (quantity == null || !(quantity > 0) || (unit && KITCHEN.has(unit))) return null;
  const { dim, factor } = unitBase(unit);
  return { dim, value: quantity * factor };
}

export const isLoose = (amount: Amount): boolean => counted(amount) === null;

const round3 = (value: number) => Math.round(value * 1000) / 1000;
/** Aufrunden, ohne dass 0,1 + 0,2 eins zu viel ergibt */
const roundUp = (value: number) => Math.ceil(round3(value) - 1e-6);

const unitOf = (dim: UnitDimension): string | null =>
  dim === 'mass' ? 'g' : dim === 'volume' ? 'ml' : dim === 'count' ? null : dim.slice('unit:'.length);

/** Summen je Art, in der Reihenfolge des ersten Vorkommens */
function sums(amounts: readonly Amount[]): Map<UnitDimension, number> {
  const result = new Map<UnitDimension, number>();
  for (const amount of amounts) {
    const c = counted(amount);
    if (c) result.set(c.dim, (result.get(c.dim) ?? 0) + c.value);
  }
  return result;
}

const toMeasured = (map: ReadonlyMap<UnitDimension, number>): Measured[] =>
  [...map].map(([dim, value]) => ({ quantity: round3(value), unit: unitOf(dim) }));

/** Zum Anzeigen zusammenfassen: Rechenbares summiert, Küchenmaße je Einheit; „etwas“ nur, wenn sonst nichts da ist */
export function summarize(amounts: readonly Amount[]): Amount[] {
  const kitchen = new Map<string, number>();
  for (const { quantity, unit } of amounts) {
    if (quantity != null && unit && KITCHEN.has(unit)) kitchen.set(unit, (kitchen.get(unit) ?? 0) + quantity);
  }
  return [...toMeasured(sums(amounts)), ...[...kitchen].map(([unit, quantity]) => ({ quantity: round3(quantity), unit }))];
}

/** Mengen für andere Portionen. Gerundet wird hier nicht, erst ganz am Ende die fehlende Menge. */
export function scale<T extends Amount>(amount: T, servings: number, recipeServings: number): T {
  return amount.quantity == null ? amount : { ...amount, quantity: (amount.quantity * servings) / recipeServings };
}

/** g und ml ab 1000 als kg und l (genau, für die Einkaufsliste) */
export function inLargeUnit({ quantity, unit }: Measured): Measured {
  if ((unit === 'g' || unit === 'ml') && quantity >= 1000) return { quantity: round3(quantity / 1000), unit: unit === 'g' ? 'kg' : 'l' };
  return { quantity, unit };
}

/** „1,5 kg“, „333 g“, „0,67“; ohne Menge leer (Einheit ohne Menge bleibt: „Prise“) */
export function amountText({ quantity, unit }: Amount): string {
  if (quantity == null) return unit ?? '';
  const base = counted({ quantity, unit });
  const small = base && (base.dim === 'mass' || base.dim === 'volume');
  const shown = small ? inLargeUnit({ quantity: base.value, unit: unitOf(base.dim) }) : { quantity, unit };
  const digits = small && shown.quantity >= 10 && (shown.unit === 'g' || shown.unit === 'ml') ? 1 : 100;
  // Ein winziger Rest soll nicht als „0“ dastehen
  return formatQuantity(Math.max(Math.round(shown.quantity * digits) / digits, 1 / digits), shown.unit);
}

export type CheckInput = {
  /** derselbe Artikel an allen Stellen des Rezepts, schon auf die Portionen gerechnet */
  own: readonly Amount[];
  /** Bedarf der anderen vorgemerkten Gerichte */
  others: readonly Amount[];
  /** Posten im Vorrat, ohne Abgelaufenes */
  stock: readonly Amount[];
  /** Einträge auf allen Listen, auch abgehakte, solange der Einkauf nicht abgeschlossen ist */
  listed: readonly Amount[];
  /** „Haben wir immer da“ */
  staple: boolean;
};

/**
 * staple = nie auf die Liste · have = nichts zu tun · need = kommt auf die Liste · ask = „Bitte prüfen“, nur mit einem Tipp dazu.
 * `because` nennt bei have und ask, worauf sich das stützt.
 */
export type CheckResult = {
  state: 'staple' | 'have' | 'need' | 'ask';
  because: 'stock' | 'list' | 'both' | 'mixed' | 'others' | null;
  /** was auf die Liste käme; null = nur der Artikel, ohne Menge */
  missing: Measured | null;
  /** vergleichbarer Teil von Vorrat und Liste */
  inStock: Measured | null;
  onList: Measured | null;
  forOthers: Measured | null;
};

const NOTHING = { because: null, missing: null, inStock: null, onList: null, forOthers: null } as const;

export function check({ own, others, stock, listed, staple }: CheckInput): CheckResult {
  if (staple) return { ...NOTHING, state: 'staple' };
  const needs = sums(own);

  // Nur Küchenmaß oder „etwas“: Es wird nichts gerechnet
  if (needs.size === 0) {
    if (listed.length) return { ...NOTHING, state: 'have', because: 'list' };
    if (stock.length) return { ...NOTHING, state: 'ask', because: 'stock' };
    return { ...NOTHING, state: 'need' };
  }
  // „2 Zwiebeln“ und „100 g Zwiebeln“ lassen sich nicht zusammenzählen
  if (needs.size > 1) return { ...NOTHING, state: 'ask', because: 'mixed' };

  const [dim, need] = [...needs][0]!;
  const unit = unitOf(dim);
  const inDim = (amounts: readonly Amount[]) => sums(amounts).get(dim) ?? 0;
  const incomparable = (amounts: readonly Amount[]) => amounts.some((a) => counted(a)?.dim !== dim);
  const h = inDim(stock);
  const l = inDim(listed);
  const o = inDim(others);
  const missing = roundUp(Math.min(need, Math.max(0, need + o - h - l)));
  const some = (value: number) => (round3(value) > 0 ? { quantity: round3(value), unit } : null);
  const facts = { missing: missing > 0 ? { quantity: missing, unit } : null, inStock: some(h), onList: some(l), forOthers: some(o) };

  if (missing <= 0) {
    const listAlone = round3(l) >= round3(need + o);
    // Ein anderes Gericht braucht vom Vorrat noch etwas, das sich nicht vergleichen lässt
    if (!listAlone && h > 0 && [...sums(others).keys()].some((d) => d !== dim)) return { ...facts, state: 'ask', because: 'others' };
    return { ...facts, state: 'have', because: round3(h) >= round3(need + o) ? 'stock' : listAlone ? 'list' : 'both' };
  }
  const stockUnclear = incomparable(stock);
  const listUnclear = incomparable(listed);
  if (stockUnclear || listUnclear) return { ...facts, state: 'ask', because: stockUnclear && listUnclear ? 'both' : stockUnclear ? 'stock' : 'list' };
  return { ...facts, state: 'need', because: null };
}
