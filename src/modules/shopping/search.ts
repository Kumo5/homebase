import { resolveMergedItem } from '@/shared/catalog/repository';
import type { ItemRow } from '@/shared/catalog/tables';
import { formatQuantity } from '@/shared/catalog/units';
import { t } from '@/shared/i18n';
import type { SearchEntry, SearchProvider } from '@/shared/search/types';
import { sortedActiveLists } from './api';
import type { ShoppingEntryRow, ShoppingListRow } from './data/tables';

/** Listen und alles, was offen darauf steht. Ein Treffer öffnet die Liste. */
export const search: SearchProvider = async ({ db, householdId }) => {
  const rows = (table: string) => db.rows(table).where('household_id').equals(householdId).toArray();
  const [listRows, entryRows, itemRows] = await Promise.all([rows('shopping_lists'), rows('shopping_list_entries'), rows('items')]);
  const lists = sortedActiveLists(listRows as ShoppingListRow[]);
  const entries = entryRows as ShoppingEntryRow[];
  const items = new Map((itemRows as ItemRow[]).map((i) => [i.id, i]));
  const address = (listId: string) => `/einkauf?liste=${listId}`;
  return lists.flatMap((list): SearchEntry[] => [
    { id: `list:${list.id}`, title: list.name, detail: t('search.shopping.list'), to: address(list.id) },
    ...entries
      .filter((e) => e.list_id === list.id && !e.deleted_at && !e.checked_at)
      .map((e) => ({
        id: e.id,
        // Nach einem Umbenennen gilt der neue Artikel, auch wenn der Eintrag noch am alten hängt
        title: items.get(resolveMergedItem(e.item_id, items))?.name ?? '…',
        detail: list.name,
        fields: e.note ? [{ label: t('search.note'), text: e.note }] : [],
        trailing: formatQuantity(e.quantity, e.unit) || null,
        to: address(list.id),
      }))
      .sort((a, b) => a.title.localeCompare(b.title, 'de')),
  ]);
};
