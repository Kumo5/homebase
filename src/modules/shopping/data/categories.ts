import { otherCategoryId, setItemCategory } from '@/shared/catalog/repository';
import type { ItemRow } from '@/shared/catalog/tables';
import type { HomebaseDB } from '@/shared/db/database';
import { restoreRow, softDeleteRow, updateRow } from '@/shared/db/repository';
import type { ShoppingEntryRow } from './tables';

/** Was beim Löschen einer Kategorie verschoben wurde (für „Rückgängig“) */
export type DeletedCategory = { categoryId: string; itemIds: string[]; entryIds: string[] };

/**
 * Kategorie löschen (Soft Delete). Ihre Artikel und Einträge (auch abgehakte) wandern nach „Sonstiges“, damit nichts
 * „ohne Kategorie“ herumliegt. „Sonstiges“ selbst lässt sich nicht löschen.
 */
export async function deleteCategory(
  db: HomebaseDB,
  householdId: string,
  categoryId: string,
  now = new Date(),
): Promise<DeletedCategory> {
  const other = otherCategoryId(householdId);
  if (categoryId === other) throw new Error('„Sonstiges“ kann nicht gelöscht werden');

  const items = ((await db.rows('items').where('household_id').equals(householdId).toArray()) as ItemRow[]).filter(
    (i) => !i.deleted_at && i.category_id === categoryId,
  );
  const entries = (
    (await db.rows('shopping_list_entries').where('household_id').equals(householdId).toArray()) as ShoppingEntryRow[]
  ).filter((e) => !e.deleted_at && e.category_id === categoryId);

  for (const i of items) await setItemCategory(db, i.id, other, now);
  for (const e of entries) await updateRow(db, 'shopping_list_entries', e.id, { category_id: other }, now);
  await softDeleteRow(db, 'categories', categoryId, now);
  return { categoryId, itemIds: items.map((i) => i.id), entryIds: entries.map((e) => e.id) };
}

/** „Rückgängig“: Kategorie zurück, verschobene Artikel und Einträge wieder hinein */
export async function restoreCategory(db: HomebaseDB, deleted: DeletedCategory, now = new Date()) {
  await restoreRow(db, 'categories', deleted.categoryId, now);
  for (const id of deleted.itemIds) await setItemCategory(db, id, deleted.categoryId, now);
  for (const id of deleted.entryIds) {
    await updateRow(db, 'shopping_list_entries', id, { category_id: deleted.categoryId }, now);
  }
}
