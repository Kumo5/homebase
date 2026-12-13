import type { CategoryRow, ItemRow } from '@/shared/catalog/tables';
import type { ShoppingEntryRow } from './tables';

export type EntryView = ShoppingEntryRow & { name: string; item: ItemRow | undefined };

export type EntryGroup = { key: string; category: CategoryRow | null; entries: EntryView[] };

const byName = (a: EntryView, b: EntryView) => a.name.localeCompare(b.name, 'de', { sensitivity: 'base' });

/** Einträge einer Liste mit Artikelnamen verbinden; gelöschte Einträge fallen weg. */
export function toEntryViews(entries: readonly ShoppingEntryRow[], items: readonly ItemRow[]): EntryView[] {
  const itemsById = new Map(items.map((i) => [i.id, i]));
  return entries
    .filter((e) => !e.deleted_at)
    .map((e) => {
      const item = itemsById.get(e.item_id);
      return { ...e, item, name: item?.name ?? '…' };
    });
}

/**
 * Offene Einträge nach Kategorie gruppieren, in Supermarkt-Reihenfolge (sort_order der Kategorie),
 * innerhalb einer Gruppe alphabetisch. Einträge ohne (oder mit gelöschter) Kategorie kommen ans Ende.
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
    .map((g) => ({ ...g, entries: g.entries.sort(byName) }))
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
