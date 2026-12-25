import { defaultListId } from '@/shared/catalog/ids';
import { isActiveStore, setItemStore } from '@/shared/catalog/manage';
import { parseQuickInput, type QuickInput } from '@/shared/catalog/quickInput';
import { rememberItem, seedCategoryPresets, setItemCategory, type HouseholdContext } from '@/shared/catalog/repository';
import type { ItemRow } from '@/shared/catalog/tables';
import type { HomebaseDB } from '@/shared/db/database';
import { createRow, putRow, restoreRow, softDeleteRow, updateRow } from '@/shared/db/repository';
import { t } from '@/shared/i18n';
import { BOOTSTRAP_UPDATED_AT } from '@/shared/sync/time';
import { effectivePriorityId, priorityInfo, priorityLevel, seedPriorityPresets, urgentPriorityId } from './priorities';
import { LIST_NAME_MAX, type PriorityRow, type ShoppingEntryRow, type ShoppingListRow } from './tables';

/**
 * Datenzugriff des Einkaufs. Alles läuft lokal über das Basis-Repository (Outbox → Sync).
 * Die Oberfläche ruft nur diese Funktionen auf, nie Dexie direkt zum Schreiben.
 */

/**
 * Erster Besuch im Einkauf: vorbelegte Kategorien und eine erste Liste „Einkaufsliste“ anlegen,
 * jeweils nur, wenn der Haushalt davon noch nie etwas hatte (auch nichts Gelöschtes).
 * Feste IDs + sehr alte Änderungszeit: zwei Geräte erzeugen identische Zeilen, echte Änderungen gewinnen.
 */
export async function ensureShoppingDefaults(db: HomebaseDB, ctx: HouseholdContext, now = new Date()) {
  await seedCategoryPresets(db, ctx, now);
  await seedPriorityPresets(db, ctx, now);
  const lists = await db.rows('shopping_lists').where('household_id').equals(ctx.householdId).count();
  if (lists > 0) return;
  await putRow(db, 'shopping_lists', {
    id: defaultListId(ctx.householdId),
    household_id: ctx.householdId,
    name: t('shopping.defaultListName'),
    sort_order: 0,
    created_by: ctx.userId,
    created_at: now.toISOString(),
    updated_at: BOOTSTRAP_UPDATED_AT,
    deleted_at: null,
  });
}

export function cleanListName(name: string): string {
  return name.replace(/\s+/g, ' ').trim().slice(0, LIST_NAME_MAX);
}

export async function createList(db: HomebaseDB, ctx: HouseholdContext, name: string, now = new Date()) {
  const lists = (await db.rows('shopping_lists').where('household_id').equals(ctx.householdId).toArray()) as ShoppingListRow[];
  const sortOrder = lists.reduce((max, l) => Math.max(max, l.sort_order), 0) + 1;
  return (await createRow(db, 'shopping_lists', { name: cleanListName(name), sort_order: sortOrder }, ctx, now)) as ShoppingListRow;
}

export function renameList(db: HomebaseDB, id: string, name: string, now = new Date()) {
  return updateRow(db, 'shopping_lists', id, { name: cleanListName(name) }, now);
}

export function deleteList(db: HomebaseDB, id: string, now = new Date()) {
  return softDeleteRow(db, 'shopping_lists', id, now);
}

export function restoreList(db: HomebaseDB, id: string, now = new Date()) {
  return restoreRow(db, 'shopping_lists', id, now);
}

/** Mehrere Listen löschen (Auswahl in der Übersicht); Rückgabe: ihre IDs für „Rückgängig“ */
export async function deleteLists(db: HomebaseDB, ids: readonly string[], now = new Date()): Promise<string[]> {
  for (const id of ids) await softDeleteRow(db, 'shopping_lists', id, now);
  return [...ids];
}

export async function restoreLists(db: HomebaseDB, ids: readonly string[], now = new Date()) {
  for (const id of ids) await restoreRow(db, 'shopping_lists', id, now);
}

export type AddResult =
  | { status: 'added'; entry: ShoppingEntryRow; item: ItemRow }
  | { status: 'exists'; entry: ShoppingEntryRow; item: ItemRow; updated: boolean; quantityChanged?: boolean; priorityChanged?: boolean }
  | { status: 'empty' };

/**
 * Artikel auf eine Liste setzen. Text versteht die Schnelleingabe („2 kg Äpfel“); ein Vorschlag kommt schon
 * zerlegt an (Name + Menge/Einheit aus dem Eingabefeld).
 * Steht der Artikel dort schon offen (nicht abgehakt), entsteht kein zweiter Eintrag.
 * Ein neuer Eintrag übernimmt vom Artikel: Kategorie, gemerktes Geschäft (falls es das noch gibt) und, wenn
 * nichts getippt wurde, die Standardmenge. „!Milch“ setzt die Priorität „Dringend“ (auch beim vorhandenen Eintrag).
 * `exact` (Rezepte): genau diese Menge, ohne Menge heißt dann wirklich ohne; dazu eine Notiz am neuen Eintrag.
 */
export async function addToList(
  db: HomebaseDB,
  ctx: HouseholdContext,
  listId: string,
  input: string | QuickInput,
  now = new Date(),
  exact?: { note: string | null },
): Promise<AddResult> {
  const parsed = typeof input === 'string' ? parseQuickInput(input) : input;
  if (!parsed.name) return { status: 'empty' };
  const item = await rememberItem(db, ctx, { name: parsed.name }, now);
  const urgentId = parsed.urgent ? await urgentFor(db, ctx.householdId) : null;

  const open = ((await db.rows('shopping_list_entries').where('list_id').equals(listId).toArray()) as ShoppingEntryRow[]).find(
    (e) => e.item_id === item.id && !e.deleted_at && !e.checked_at,
  );
  if (open) {
    // Neue Menge getippt („3 Äpfel“)? Dann die Menge des offenen Eintrags ersetzen statt sie zu verwerfen.
    const patch: Partial<ShoppingEntryRow> = {};
    if (parsed.quantity !== null && (parsed.quantity !== open.quantity || parsed.unit !== open.unit)) {
      patch.quantity = parsed.quantity;
      patch.unit = parsed.unit;
    }
    // „!“ hebt nur an: Eine schon wichtige Priorität (z. B. eigene „Sehr dringend“) bleibt stehen
    if (urgentId && open.priority_id !== urgentId && !(await isHighPriority(db, ctx.householdId, open))) {
      patch.priority_id = urgentId;
    }
    if (Object.keys(patch).length) {
      const changed = (await updateRow(db, 'shopping_list_entries', open.id, patch, now)) as ShoppingEntryRow;
      return {
        status: 'exists',
        entry: changed,
        item,
        updated: true,
        quantityChanged: 'quantity' in patch,
        priorityChanged: 'priority_id' in patch,
      };
    }
    return { status: 'exists', entry: open, item, updated: false };
  }

  const typed = parsed.quantity !== null || exact !== undefined;
  const entry = (await createRow(
    db,
    'shopping_list_entries',
    {
      list_id: listId,
      item_id: item.id,
      quantity: typed ? parsed.quantity : (item.default_quantity ?? null),
      unit: typed ? parsed.unit : item.default_quantity != null ? (item.default_unit ?? null) : null,
      note: exact?.note ?? null,
      category_id: item.category_id,
      store_id: (await isActiveStore(db, ctx.householdId, item.default_store_id)) ? item.default_store_id : null,
      priority_id: urgentId,
      checked_at: null,
      checked_by: null,
    },
    ctx,
    now,
  )) as ShoppingEntryRow;
  return { status: 'added', entry, item };
}

async function isHighPriority(db: HomebaseDB, householdId: string, entry: ShoppingEntryRow): Promise<boolean> {
  const rows = (await db.rows('shopping_priorities').where('household_id').equals(householdId).toArray()) as PriorityRow[];
  const info = priorityInfo(rows, householdId);
  return priorityLevel(effectivePriorityId(entry, info), info) === 'high';
}

async function urgentFor(db: HomebaseDB, householdId: string): Promise<string | null> {
  const rows = (await db.rows('shopping_priorities').where('household_id').equals(householdId).toArray()) as PriorityRow[];
  return urgentPriorityId(priorityInfo(rows, householdId), householdId);
}

export function setChecked(db: HomebaseDB, entryId: string, checked: boolean, userId: string, now = new Date()) {
  return updateRow(
    db,
    'shopping_list_entries',
    entryId,
    checked ? { checked_at: now.toISOString(), checked_by: userId } : { checked_at: null, checked_by: null },
    now,
  );
}

export type EntryPatch = Partial<
  Pick<ShoppingEntryRow, 'quantity' | 'unit' | 'note' | 'category_id' | 'store_id' | 'priority_id'>
>;

/**
 * Eintrag ändern. Eine neue Kategorie und ein neues Geschäft merkt sich auch der Artikel (nächstes Mal gleich
 * richtig). Die Priorität gilt nur für diesen Eintrag.
 */
export async function updateEntry(db: HomebaseDB, entryId: string, patch: EntryPatch, now = new Date()) {
  const before = (await db.rows('shopping_list_entries').get(entryId)) as ShoppingEntryRow | undefined;
  if (!before) return;
  await updateRow(db, 'shopping_list_entries', entryId, patch, now);
  if (patch.category_id !== undefined && patch.category_id !== before.category_id) {
    await setItemCategory(db, before.item_id, patch.category_id, now);
  }
  if (patch.store_id !== undefined && patch.store_id !== (before.store_id ?? null)) {
    await setItemStore(db, before.item_id, patch.store_id, now);
  }
}

/** Priorität mehrerer Einträge auf einmal setzen (Auswahl); null = Normal. Rückgabe: vorherige Werte (Rückgängig) */
export async function setEntriesPriority(
  db: HomebaseDB,
  ids: readonly string[],
  priorityId: string | null,
  now = new Date(),
): Promise<{ id: string; priority_id: string | null }[]> {
  const before: { id: string; priority_id: string | null }[] = [];
  for (const id of ids) {
    const entry = (await db.rows('shopping_list_entries').get(id)) as ShoppingEntryRow | undefined;
    if (!entry || entry.deleted_at || (entry.priority_id ?? null) === priorityId) continue;
    before.push({ id, priority_id: entry.priority_id ?? null });
    await updateRow(db, 'shopping_list_entries', id, { priority_id: priorityId }, now);
  }
  return before;
}

export async function restoreEntriesPriority(
  db: HomebaseDB,
  previous: readonly { id: string; priority_id: string | null }[],
  now = new Date(),
) {
  for (const p of previous) await updateRow(db, 'shopping_list_entries', p.id, { priority_id: p.priority_id }, now);
}

export function removeEntry(db: HomebaseDB, entryId: string, now = new Date()) {
  return softDeleteRow(db, 'shopping_list_entries', entryId, now);
}

/** Mehrere Einträge auf einmal von der Liste nehmen (Auswahl); Rückgabe: IDs für „Rückgängig“ */
export async function removeEntries(db: HomebaseDB, ids: readonly string[], now = new Date()): Promise<string[]> {
  for (const id of ids) await softDeleteRow(db, 'shopping_list_entries', id, now);
  return [...ids];
}

export function restoreEntries(db: HomebaseDB, entryIds: readonly string[], now = new Date()) {
  return Promise.all(entryIds.map((id) => restoreRow(db, 'shopping_list_entries', id, now)));
}

/** „Einkauf abschließen“: abgehakte Einträge von der Liste nehmen. Rückgabe: ihre IDs (für Rückgängig). */
/** Abgehakte Einträge entfernen; mit `onlyIds` nur diese (bei aktivem Filter bleibt Ausgeblendetes stehen) */
export async function finishShopping(
  db: HomebaseDB,
  listId: string,
  now = new Date(),
  onlyIds?: ReadonlySet<string>,
): Promise<string[]> {
  const done = ((await db.rows('shopping_list_entries').where('list_id').equals(listId).toArray()) as ShoppingEntryRow[]).filter(
    (e) => e.checked_at && !e.deleted_at && (!onlyIds || onlyIds.has(e.id)),
  );
  for (const e of done) await softDeleteRow(db, 'shopping_list_entries', e.id, now);
  return done.map((e) => e.id);
}
