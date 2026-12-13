import type { HomebaseDB } from '@/shared/db/database';
import { createRow, putRow, updateRow, type WriteContext } from '@/shared/db/repository';
import { t } from '@/shared/i18n';
import { BOOTSTRAP_UPDATED_AT } from '@/shared/sync/time';
import type { SyncRow } from '@/shared/sync/types';
import { itemId, presetCategoryId } from './ids';
import { cleanName, ITEM_NAME_MAX, nameKey } from './names';
import { CATEGORY_PRESETS } from './presets';
import type { ItemRow } from './tables';

export type HouseholdContext = WriteContext & { householdId: string };

/**
 * Legt die vorbelegten Kategorien an, falls dieser Haushalt noch gar keine hat (auch keine gelöschten).
 * Feste IDs + sehr alte Änderungszeit wie beim Haushalt (docs/DATENBANK.md, Abschnitt 2): Legen zwei Geräte
 * sie gleichzeitig an, entstehen identische Zeilen; echte Änderungen anderer Geräte gewinnen immer.
 * Rückgabe: true, wenn angelegt wurde.
 */
export async function seedCategoryPresets(db: HomebaseDB, ctx: HouseholdContext, now = new Date()): Promise<boolean> {
  const existing = await db.rows('categories').where('household_id').equals(ctx.householdId).count();
  if (existing > 0) return false;
  for (const [index, preset] of CATEGORY_PRESETS.entries()) {
    const row: SyncRow = {
      id: presetCategoryId(ctx.householdId, preset.key),
      household_id: ctx.householdId,
      name: t(preset.name),
      sort_order: (index + 1) * 10,
      icon: preset.icon,
      created_by: ctx.userId,
      created_at: now.toISOString(),
      updated_at: BOOTSTRAP_UPDATED_AT,
      deleted_at: null,
    };
    await putRow(db, 'categories', row);
  }
  return true;
}

/** Kategorie für neue Artikel: „Sonstiges“, falls vorhanden und nicht gelöscht */
async function fallbackCategoryId(db: HomebaseDB, householdId: string): Promise<string | null> {
  const id = presetCategoryId(householdId, 'sonstiges');
  const row = await db.rows('categories').get(id);
  return row && !row.deleted_at ? id : null;
}

/**
 * Merkt sich einen Artikel beim Hinzufügen zu einer Liste (feste ID aus Haushalt + Name):
 * - neu → anlegen (Kategorie „Sonstiges“, bis man sie ändert),
 * - bekannt → Häufigkeit +1, zuletzt benutzt; ein gelöschter bekannter Artikel wird wiederhergestellt.
 * Der Anzeigename eines bekannten Artikels bleibt, wie er ist.
 */
export async function rememberItem(
  db: HomebaseDB,
  ctx: HouseholdContext,
  input: { name: string },
  now = new Date(),
): Promise<ItemRow> {
  const name = cleanName(input.name).slice(0, ITEM_NAME_MAX);
  const key = nameKey(name);
  if (!key) throw new Error('Artikelname fehlt');
  const id = itemId(ctx.householdId, key);
  const existing = (await db.rows('items').get(id)) as ItemRow | undefined;
  const usedAt = now.toISOString();

  if (existing) {
    const updated = await updateRow(
      db,
      'items',
      id,
      { deleted_at: null, use_count: existing.use_count + 1, last_used_at: usedAt },
      now,
    );
    return updated as ItemRow;
  }
  const created = await createRow(
    db,
    'items',
    {
      id,
      name,
      name_key: key,
      category_id: await fallbackCategoryId(db, ctx.householdId),
      default_quantity: null,
      default_unit: null,
      is_favorite: false,
      use_count: 1,
      last_used_at: usedAt,
    },
    ctx,
    now,
  );
  return created as ItemRow;
}

export function setItemFavorite(db: HomebaseDB, id: string, favorite: boolean, now = new Date()) {
  return updateRow(db, 'items', id, { is_favorite: favorite }, now);
}

/** Kategorie eines Artikels merken (beim nächsten Mal landet er gleich richtig). */
export function setItemCategory(db: HomebaseDB, id: string, categoryId: string | null, now = new Date()) {
  return updateRow(db, 'items', id, { category_id: categoryId }, now);
}
