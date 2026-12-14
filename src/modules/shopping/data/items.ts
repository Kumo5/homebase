import { updateItemDefaults, type ItemDefaults } from '@/shared/catalog/manage';
import { cleanName } from '@/shared/catalog/names';
import type { HouseholdContext, RenameResult } from '@/shared/catalog/repository';
import type { ItemRow } from '@/shared/catalog/tables';
import type { HomebaseDB } from '@/shared/db/database';
import { updateRow } from '@/shared/db/repository';
import { renameItemEverywhere } from './merge';
import type { ShoppingEntryRow } from './tables';

/**
 * „Artikel bearbeiten“ in der Verwaltung (Phase 3c): Name (Umbenennen wie im Eintrag, also ggf. Umzug),
 * Kategorie, Geschäft, Favorit, Standardmenge.
 * Offene Einträge des Artikels, die noch die BISHERIGE Kategorie bzw. das bisherige Geschäft des Artikels
 * hatten, ziehen mit um. Einträge, bei denen jemand bewusst etwas anderes gewählt hat, bleiben, wie sie sind.
 */
export async function saveItemEdit(
  db: HomebaseDB,
  ctx: HouseholdContext,
  itemId: string,
  input: { name: string; defaults: ItemDefaults },
  now = new Date(),
): Promise<RenameResult | null> {
  const before = (await db.rows('items').get(itemId)) as ItemRow | undefined;
  if (!before) throw new Error('Artikel nicht gefunden');
  let id = itemId;
  let result: RenameResult | null = null;
  const name = cleanName(input.name);
  if (name && name !== before.name) {
    result = await renameItemEverywhere(db, ctx, itemId, name, now);
    id = result.item.id;
  }
  const target = (await db.rows('items').get(id)) as ItemRow;
  const changed = Object.fromEntries(
    Object.entries(input.defaults).filter(([key, value]) => (target as Record<string, unknown>)[key] !== value),
  ) as ItemDefaults;
  if (Object.keys(changed).length) await updateItemDefaults(db, id, changed, now);

  const followCategory = input.defaults.category_id !== undefined && input.defaults.category_id !== before.category_id;
  const followStore =
    input.defaults.default_store_id !== undefined && input.defaults.default_store_id !== (before.default_store_id ?? null);
  if (followCategory || followStore) {
    const entries = (
      (await db.rows('shopping_list_entries').where('household_id').equals(ctx.householdId).toArray()) as ShoppingEntryRow[]
    ).filter((e) => e.item_id === id && !e.deleted_at && !e.checked_at);
    for (const entry of entries) {
      const patch: Partial<ShoppingEntryRow> = {};
      if (followCategory && (entry.category_id ?? null) === (before.category_id ?? null)) {
        patch.category_id = input.defaults.category_id ?? null;
      }
      if (followStore && (entry.store_id ?? null) === (before.default_store_id ?? null)) {
        patch.store_id = input.defaults.default_store_id ?? null;
      }
      if (Object.keys(patch).length) await updateRow(db, 'shopping_list_entries', entry.id, patch, now);
    }
  }
  return result;
}
