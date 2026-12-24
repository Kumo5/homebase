import type { CategoryRow, ItemRow, StoreRow } from '@/shared/catalog/tables';
import { effectivePriorityId, priorityLevel, type PriorityInfo, type PriorityLevel } from './priorities';
import type { PriorityRow, ShoppingEntryRow } from './tables';

export type EntryView = ShoppingEntryRow & {
  name: string;
  item: ItemRow | undefined;
  /** Priorität, die gilt (eigene oder „Normal“); null nur, solange die Prioritäten noch nicht geladen sind */
  priority: PriorityRow | null;
  /** „high“ = wichtiger als Normal (fällt auf), „low“ = weniger wichtig (kleiner Hinweis) */
  level: PriorityLevel;
  /** zugewiesenes Geschäft, sofern es das noch gibt */
  store: StoreRow | null;
};

/** Was die Einträge zusätzlich zum Artikel brauchen (Prioritäten, Geschäfte) */
export type EntryLookups = { priorities: PriorityInfo; stores: readonly StoreRow[] };

export type EntryGroup = { key: string; category: CategoryRow | null; entries: EntryView[] };

/** Einmal angelegt: `localeCompare` baut die Sortierregeln sonst bei jedem Vergleich neu auf (spürbar bei langen Listen) */
const collator = new Intl.Collator('de', { sensitivity: 'base' });

/** Innerhalb einer Kategorie: Platz des Artikels (Drag & Drop, gilt für alle Listen), sonst alphabetisch */
const byPlace = (a: EntryView, b: EntryView) => {
  const pa = a.item?.sort_order ?? Number.POSITIVE_INFINITY;
  const pb = b.item?.sort_order ?? Number.POSITIVE_INFINITY;
  if (pa !== pb) return pa < pb ? -1 : 1;
  return collator.compare(a.name, b.name);
};

/**
 * Einträge einer Liste mit Artikelnamen, Priorität und Geschäft verbinden; gelöschte Einträge fallen weg.
 * Eine gelöschte Priorität zählt als „Normal“, ein gelöschtes Geschäft als „ohne Geschäft“.
 */
export function toEntryViews(
  entries: readonly ShoppingEntryRow[],
  items: readonly ItemRow[],
  lookups?: EntryLookups,
): EntryView[] {
  const itemsById = new Map(items.map((i) => [i.id, i]));
  const storesById = new Map((lookups?.stores ?? []).filter((s) => !s.deleted_at).map((s) => [s.id, s]));
  return entries
    .filter((e) => !e.deleted_at)
    .map((e) => {
      const item = itemsById.get(e.item_id);
      const info = lookups?.priorities;
      const priorityId = info ? effectivePriorityId(e, info) : null;
      return {
        ...e,
        item,
        name: item?.name ?? '…',
        priority: (info && priorityId && info.byId.get(priorityId)) || null,
        level: info && priorityId ? priorityLevel(priorityId, info) : 'normal',
        store: (e.store_id && storesById.get(e.store_id)) || null,
      };
    });
}

/**
 * Offene Einträge nach Kategorie gruppieren, in Supermarkt-Reihenfolge (sort_order der Kategorie),
 * innerhalb einer Gruppe nach Platz des Artikels, dann alphabetisch. Einträge ohne (oder mit gelöschter) Kategorie kommen ans Ende.
 */
export function groupOpenEntries(entries: readonly EntryView[], categories: readonly CategoryRow[]): EntryGroup[] {
  const active = new Map(categories.filter((c) => !c.deleted_at).map((c) => [c.id, c]));
  const groups = new Map<string, EntryGroup>();
  for (const entry of entries) {
    if (entry.checked_at) continue;
    const category = (entry.category_id && active.get(entry.category_id)) || null;
    const key = category?.id ?? 'none';
    let group = groups.get(key);
    if (!group) groups.set(key, (group = { key, category, entries: [] }));
    group.entries.push(entry);
  }
  return [...groups.values()]
    .map((g) => ({ ...g, entries: g.entries.sort(byPlace) }))
    .sort((a, b) => {
      if (!a.category) return 1;
      if (!b.category) return -1;
      return a.category.sort_order - b.category.sort_order || a.category.name.localeCompare(b.category.name, 'de');
    });
}

/** Abgehakte Einträge, zuletzt abgehakte zuerst */
export function checkedEntries(entries: readonly EntryView[]): EntryView[] {
  return entries.filter((e) => e.checked_at).sort((a, b) => (b.checked_at ?? '').localeCompare(a.checked_at ?? ''));
}
