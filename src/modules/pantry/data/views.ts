import { resolveMergedItem } from '@/shared/catalog/repository';
import { searchKey } from '@/shared/catalog/names';
import type { CategoryRow, ItemRow } from '@/shared/catalog/tables';
import type { HomebaseDB } from '@/shared/db/database';
import { updateRow } from '@/shared/db/repository';
import { addDays, expiryState, localDateOf, needsAttention, type ExpiryState } from './expiry';
import { amountText, isBelow } from './minimums';
import type { LocationRow, MinimumRow, StockRow } from './tables';

/** Ein Posten für die Anzeige: mit Artikelname und Foto (nach einem Umbenennen der gültige Artikel) */
export type StockView = StockRow & {
  name: string;
  imagePath: string | null;
  state: ExpiryState | null;
  /** gültiger Artikel (nach einem Umbenennen der neue, auch bevor der Posten umgehängt ist) */
  itemId: string;
  categoryId: string | null;
  /** Seit wann im Vorrat: stored_on, bei älteren Posten der Tag des Anlegens */
  storedOn: string;
  /** Haltbarkeit des Artikels in Tagen (null = unbekannt) */
  shelfLifeDays: number | null;
};

export function toStockViews(stock: readonly StockRow[], items: readonly ItemRow[], today: string): StockView[] {
  const byId = new Map(items.map((i) => [i.id, i]));
  return stock
    .filter((s) => !s.deleted_at)
    .map((s) => {
      const itemId = resolveMergedItem(s.item_id, byId);
      const item = byId.get(itemId);
      return {
        ...s,
        itemId,
        categoryId: item?.category_id ?? null,
        name: item?.name ?? '?',
        imagePath: item?.image_path ?? null,
        state: expiryState(s.expires_on, today),
        storedOn: s.stored_on ?? localDateOf(s.created_at),
        shelfLifeDays: item?.shelf_life_days ?? null,
      };
    });
}

/** Innerhalb eines Lagerorts: zuerst was am frühesten abläuft, ohne Datum danach; dann nach Namen */
export function byExpiryThenName(a: StockView, b: StockView): number {
  if (a.expires_on !== b.expires_on) {
    if (!a.expires_on) return 1;
    if (!b.expires_on) return -1;
    return a.expires_on.localeCompare(b.expires_on);
  }
  return a.name.localeCompare(b.name, 'de') || a.created_at.localeCompare(b.created_at);
}

export type StockFilter = {
  /** nur dieser Lagerort; 'none' = ohne Lagerort; null = alle */
  location: string | 'none' | null;
  /** nur was abgelaufen ist oder in höchstens 3 Tagen abläuft */
  expiring: boolean;
  /** Suchtext (Name) */
  query?: string;
};

/** Sortierung im Vorrat (je Gerät gemerkt, Phase 4c) */
export type StockSort = 'ablauf' | 'name' | 'kategorie';
export const STOCK_SORTS: readonly StockSort[] = ['ablauf', 'name', 'kategorie'];

/** Nach Namen, bei gleichem Namen was früher abläuft zuerst */
export function byNameThenExpiry(a: StockView, b: StockView): number {
  return a.name.localeCompare(b.name, 'de') || byExpiryThenName(a, b);
}

/**
 * Eine Gruppe in der Anzeige: ein Lagerort (Sortierung Ablaufdatum/Name) oder eine Kategorie (Sortierung Kategorie).
 * location/category null = „Ohne Lagerort“ bzw. „Ohne Kategorie“.
 */
export type StockGroup = {
  key: string;
  kind: 'location' | 'category';
  location: LocationRow | null;
  category: CategoryRow | null;
  rows: StockView[];
};

/** Passt der Posten zum Filter? (Lagerort, „Läuft bald ab“, Suche) */
export function matchesFilter(view: StockView, activeLocations: ReadonlySet<string>, filter: StockFilter, today: string): boolean {
  const locationId = view.location_id && activeLocations.has(view.location_id) ? view.location_id : null;
  if (filter.location === 'none' ? locationId !== null : filter.location && locationId !== filter.location) return false;
  if (filter.expiring && !needsAttention(view.expires_on, today)) return false;
  const q = filter.query ? searchKey(filter.query) : '';
  return !q || searchKey(view.name).includes(q);
}

/**
 * Posten gruppieren. Standard: nach Lagerort in der Reihenfolge der Lagerorte, „Ohne Lagerort“ (auch: Lagerort
 * gelöscht) zuletzt. Sortierung „Kategorie“: nach Kategorie in der Einkaufs-Reihenfolge, „Ohne Kategorie“ zuletzt.
 * Leere Gruppen fallen weg.
 */
export function groupStock(
  views: readonly StockView[],
  locations: readonly LocationRow[],
  filter: StockFilter,
  today: string,
  options: { sort?: StockSort; categories?: readonly CategoryRow[] } = {},
): StockGroup[] {
  const sort = options.sort ?? 'ablauf';
  const compare = sort === 'ablauf' ? byExpiryThenName : byNameThenExpiry;
  const active = new Map(locations.map((l) => [l.id, l]));
  const activeIds = new Set(active.keys());
  const shown = views.filter((v) => matchesFilter(v, activeIds, filter, today));

  if (sort === 'kategorie') {
    const categories = options.categories ?? [];
    const known = new Set(categories.map((c) => c.id));
    const groups = new Map<string | null, StockView[]>();
    for (const view of shown) {
      const key = view.categoryId && known.has(view.categoryId) ? view.categoryId : null;
      groups.set(key, [...(groups.get(key) ?? []), view]);
    }
    const result: StockGroup[] = [];
    for (const category of categories) {
      const rows = groups.get(category.id);
      if (rows?.length) result.push({ key: `k-${category.id}`, kind: 'category', location: null, category, rows: rows.sort(compare) });
    }
    const loose = groups.get(null);
    if (loose?.length) result.push({ key: 'k-ohne', kind: 'category', location: null, category: null, rows: loose.sort(compare) });
    return result;
  }

  const groups = new Map<string | null, StockView[]>();
  for (const view of shown) {
    const locationId = view.location_id && active.has(view.location_id) ? view.location_id : null;
    groups.set(locationId, [...(groups.get(locationId) ?? []), view]);
  }
  const result: StockGroup[] = [];
  for (const location of locations) {
    const rows = groups.get(location.id);
    if (rows?.length) result.push({ key: `o-${location.id}`, kind: 'location', location, category: null, rows: rows.sort(compare) });
  }
  const loose = groups.get(null);
  if (loose?.length) result.push({ key: 'o-ohne', kind: 'location', location: null, category: null, rows: loose.sort(compare) });
  return result;
}

/** Übersicht der Lagerorte: Anzahl Posten und ob dort etwas bald abläuft (null = „Ohne Lagerort“) */
export type LocationSummary = { count: number; attention: boolean };

export function summarizeLocations(views: readonly StockView[], locations: readonly LocationRow[], today: string): Map<string | null, LocationSummary> {
  const active = new Set(locations.map((l) => l.id));
  const result = new Map<string | null, LocationSummary>();
  for (const view of views) {
    const key = view.location_id && active.has(view.location_id) ? view.location_id : null;
    const prev = result.get(key) ?? { count: 0, attention: false };
    result.set(key, { count: prev.count + 1, attention: prev.attention || needsAttention(view.expires_on, today) });
  }
  return result;
}

// ------------------------------------------------------------------------------------------------ Startseite (4d)

export type TileLocation = { key: string; name: string; attention: boolean; /** so viele Posten liegen dort */ count: number };

/**
 * Inhalt der Vorrat-Kachel (Wunsch 2026-12-19, wie die Einkauf-Kachel): die Lagerorte in ihrer Reihenfolge,
 * je Ort nur „läuft dort etwas bald ab ja/nein“. „Ohne Lagerort“ steht zuletzt und nur, wenn dort etwas liegt.
 * `locations` kommt schon sortiert und ohne gelöschte (useLocations).
 */
export function tileLocations(
  views: readonly StockView[],
  locations: readonly LocationRow[],
  today: string,
  looseName: string,
): TileLocation[] {
  const summary = summarizeLocations(views, locations, today);
  const all: TileLocation[] = locations.map((l) => ({ key: l.id, name: l.name, attention: Boolean(summary.get(l.id)?.attention), count: summary.get(l.id)?.count ?? 0 }));
  const loose = summary.get(null);
  if (loose) all.push({ key: 'ohne', name: looseName, attention: loose.attention, count: loose.count });
  return all;
}

/** Was abgelaufen ist oder bald abläuft, das Früheste zuerst */
export const soonExpiring = (views: readonly StockView[], today: string): StockView[] =>
  views.filter((v) => needsAttention(v.expires_on, today)).sort(byExpiryThenName);

// ------------------------------------------------------------------------------------------------ Oft weggeworfen (4d)

/** Zeitraum der Liste „Oft weggeworfen“ (Plan 4d) */
export const THROWN_AWAY_DAYS = 90;

export type ThrownAwayView = { itemId: string; name: string; count: number; last: string };

/**
 * Was in den letzten 90 Tagen weggeworfen wurde, je Artikel (nach einem Umbenennen beim gültigen Artikel):
 * am häufigsten zuerst, bei Gleichstand das zuletzt Weggeworfene.
 */
export function thrownAwayStats(
  rows: readonly StockRow[],
  items: readonly ItemRow[],
  today: string,
  days = THROWN_AWAY_DAYS,
): ThrownAwayView[] {
  const byId = new Map(items.map((i) => [i.id, i]));
  const since = addDays(today, -days);
  const result = new Map<string, ThrownAwayView>();
  for (const row of rows) {
    if (row.outcome !== 'weggeworfen' || !row.deleted_at) continue;
    const day = localDateOf(row.deleted_at);
    if (day < since) continue;
    const itemId = resolveMergedItem(row.item_id, byId);
    const prev = result.get(itemId);
    result.set(itemId, {
      itemId,
      name: byId.get(itemId)?.name ?? '?',
      count: (prev?.count ?? 0) + 1,
      last: prev && prev.last > day ? prev.last : day,
    });
  }
  return [...result.values()].sort((a, b) => b.count - a.count || b.last.localeCompare(a.last) || a.name.localeCompare(b.name, 'de'));
}

// ------------------------------------------------------------------------------------------------ Nachkaufen (4b)

export type BelowView = { itemId: string; name: string; minimum: MinimumRow; have: string; need: string };

/**
 * Filter „Nachkaufen“: alle Artikel unter Mindestbestand, auch solche, von denen gar nichts mehr da ist
 * (die sonst unsichtbar wären, weil der Vorrat nur Posten zeigt). Nach Namen sortiert.
 */
export function belowMinimum(minimums: readonly MinimumRow[], stock: readonly StockRow[], items: readonly ItemRow[]): BelowView[] {
  const byId = new Map(items.map((i) => [i.id, i]));
  const result: BelowView[] = [];
  for (const m of minimums) {
    if (m.deleted_at) continue;
    const item = byId.get(m.item_id);
    if (!item || item.deleted_at) continue;
    const own = stock.filter((s) => s.item_id === m.item_id);
    if (!isBelow(own, m)) continue;
    result.push({ itemId: m.item_id, name: item.name, minimum: m, ...amountText(own, m) });
  }
  return result.sort((a, b) => a.name.localeCompare(b.name, 'de'));
}

// ------------------------------------------------------------------------------------------------ Umbenennen

/** Posten, die auf einen umgezogenen (umbenannten) Artikel zeigen? */
export function needsStockRepair(stock: readonly StockRow[], items: readonly ItemRow[]): boolean {
  const merged = new Set(items.filter((i) => i.merged_into).map((i) => i.id));
  return merged.size > 0 && stock.some((s) => !s.deleted_at && merged.has(s.item_id));
}

/**
 * Posten auf den gültigen Artikel umhängen, sobald dieses Gerät einen Umzug kennt (wie die Einkaufseinträge,
 * docs/SYNC.md 4c). Posten werden nie zusammengelegt (jeder Kauf bleibt eigen). Idempotent.
 * Rückgabe: Anzahl umgehängter Posten.
 */
export async function repairMergedStock(db: HomebaseDB, householdId: string, now = new Date()): Promise<number> {
  const items = (await db.rows('items').where('household_id').equals(householdId).toArray()) as ItemRow[];
  if (!items.some((i) => i.merged_into)) return 0;
  const byId = new Map(items.map((i) => [i.id, i]));
  const stock = (await db.rows('pantry_stock').where('household_id').equals(householdId).toArray()) as StockRow[];
  let changed = 0;
  for (const s of stock) {
    if (s.deleted_at) continue;
    const target = resolveMergedItem(s.item_id, byId);
    if (target !== s.item_id && byId.has(target)) {
      await updateRow(db, 'pantry_stock', s.id, { item_id: target }, now);
      changed++;
    }
  }
  return changed;
}
