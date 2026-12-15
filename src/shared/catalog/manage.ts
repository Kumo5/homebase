import type { HomebaseDB } from '@/shared/db/database';
import { createRow, restoreRow, softDeleteRow, updateRow } from '@/shared/db/repository';
import { cleanName, nameKey } from './names';
import { byPlaceThenName, reorderWithSlots, SORT_STEP } from './order';
import type { HouseholdContext } from './repository';
import type { ItemRow, StoreRow } from './tables';

/**
 * Geschäfte verwalten und bekannte Artikel pflegen (Phase 3c). Gemeinsam für den ganzen Haushalt.
 *
 * Geschäfte: Löschen ist ein Soft Delete. Einträge und Artikel, die darauf zeigen, werden NICHT umgeschrieben:
 * Sie gelten einfach als „ohne Geschäft“, bis das Geschäft (per „Rückgängig“) zurückkommt. So bleibt auch
 * ein Gerät, das offline noch das alte Geschäft zuweist, ohne Waisen.
 */

export const STORE_NAME_MAX = 50;

export function activeStores(rows: readonly StoreRow[]): StoreRow[] {
  return rows.filter((s) => !s.deleted_at).sort(byPlaceThenName);
}

/**
 * Gibt es schon einen anderen (nicht gelöschten) Eintrag mit diesem Namen? Groß/klein und Leerzeichen zählen
 * nicht. Für Kategorien, Geschäfte und Prioritäten: doppelte Namen verwirren in Listen und Filtern.
 */
export function findDuplicateName<T extends { id: string; name: string; deleted_at?: string | null }>(
  rows: readonly T[],
  name: string,
  exceptId?: string | null,
): T | undefined {
  const key = nameKey(name);
  if (!key) return undefined;
  return rows.find((r) => !r.deleted_at && r.id !== exceptId && nameKey(r.name) === key);
}

async function householdStores(db: HomebaseDB, householdId: string): Promise<StoreRow[]> {
  return (await db.rows('stores').where('household_id').equals(householdId).toArray()) as StoreRow[];
}

export function cleanStoreName(name: string): string {
  return cleanName(name).slice(0, STORE_NAME_MAX);
}

/** Neues Geschäft kommt ans Ende. Name bleibt so, wie getippt (Marken wie „dm“), keine Großschreibung. */
export async function createStore(db: HomebaseDB, ctx: HouseholdContext, name: string, now = new Date()): Promise<StoreRow> {
  const clean = cleanStoreName(name);
  if (!clean) throw new Error('Name des Geschäfts fehlt');
  const last = activeStores(await householdStores(db, ctx.householdId)).at(-1)?.sort_order ?? 0;
  return (await createRow(db, 'stores', { name: clean, sort_order: last + SORT_STEP }, ctx, now)) as StoreRow;
}

export function renameStore(db: HomebaseDB, id: string, name: string, now = new Date()) {
  const clean = cleanStoreName(name);
  if (!clean) throw new Error('Name des Geschäfts fehlt');
  return updateRow(db, 'stores', id, { name: clean }, now);
}

export function deleteStore(db: HomebaseDB, id: string, now = new Date()) {
  return softDeleteRow(db, 'stores', id, now);
}

export function restoreStore(db: HomebaseDB, id: string, now = new Date()) {
  return restoreRow(db, 'stores', id, now);
}

export async function reorderStores(db: HomebaseDB, householdId: string, shownNewOrder: readonly string[], now = new Date()) {
  const all = activeStores(await householdStores(db, householdId));
  const byId = new Map(all.map((s) => [s.id, s]));
  const ordered = reorderWithSlots(
    all.map((s) => s.id),
    shownNewOrder,
  );
  for (const [index, id] of ordered.entries()) {
    const place = (index + 1) * SORT_STEP;
    if (byId.get(id)?.sort_order !== place) await updateRow(db, 'stores', id, { sort_order: place }, now);
  }
}

/** Geschäft, das sich ein Artikel merkt (neue Einträge bekommen es automatisch) */
export function setItemStore(db: HomebaseDB, itemId: string, storeId: string | null, now = new Date()) {
  return updateRow(db, 'items', itemId, { default_store_id: storeId }, now);
}

/** Ist dieses Geschäft (noch) vorhanden? Sonst zählt „ohne Geschäft“. */
export async function isActiveStore(db: HomebaseDB, householdId: string, storeId: string | null | undefined): Promise<boolean> {
  if (!storeId) return false;
  const store = (await db.rows('stores').get(storeId)) as StoreRow | undefined;
  return Boolean(store && !store.deleted_at && store.household_id === householdId);
}

// ---------------------------------------------------------------------------------------- bekannte Artikel

/** Artikel, die in „Artikel verwalten“ erscheinen: nicht gelöscht, nicht umgezogen */
export function knownItems(rows: readonly ItemRow[]): ItemRow[] {
  return rows.filter((i) => !i.deleted_at && !i.merged_into);
}

export type ItemDefaults = Partial<
  Pick<ItemRow, 'category_id' | 'default_store_id' | 'is_favorite' | 'default_quantity' | 'default_unit'>
>;

/** Einstellungen eines bekannten Artikels ändern (Name: über renameItem bzw. renameItemEverywhere) */
export function updateItemDefaults(db: HomebaseDB, id: string, patch: ItemDefaults, now = new Date()) {
  return updateRow(db, 'items', id, patch, now);
}

/** Was beim Vergessen geändert wurde (für „Rückgängig“) */
export type ForgottenItem = { id: string; wasFavorite: boolean };

/**
 * Artikel „vergessen“ (Soft Delete): Er erscheint nicht mehr in Vorschlägen, Favoriten und der Verwaltung.
 * Einträge, die schon auf Listen stehen, bleiben. Tippt jemand den Namen wieder ein, kommt er zurück
 * (rememberItem), dann aber nicht mehr als Favorit.
 */
export async function forgetItems(db: HomebaseDB, ids: readonly string[], now = new Date()): Promise<ForgottenItem[]> {
  const done: ForgottenItem[] = [];
  for (const id of ids) {
    const item = (await db.rows('items').get(id)) as ItemRow | undefined;
    if (!item || item.deleted_at) continue;
    await updateRow(db, 'items', id, { deleted_at: now.toISOString(), is_favorite: false }, now);
    done.push({ id, wasFavorite: item.is_favorite });
  }
  return done;
}

export async function restoreItems(db: HomebaseDB, forgotten: readonly ForgottenItem[], now = new Date()) {
  for (const f of forgotten) await updateRow(db, 'items', f.id, { deleted_at: null, is_favorite: f.wasFavorite }, now);
}
