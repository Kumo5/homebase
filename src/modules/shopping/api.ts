import type { HouseholdContext } from '@/shared/catalog/repository';
import type { HomebaseDB } from '@/shared/db/database';
import { t } from '@/shared/i18n';
import { addToList, createList, ensureShoppingDefaults, removeEntry } from './data/repository';
import type { ShoppingEntryRow, ShoppingListRow } from './data/tables';

/**
 * Öffentliche Schnittstelle des Einkaufs für andere Module (Regel: Module importieren voneinander nur api.ts).
 * Erster Nutzer: Vorrat (Phase 4b) – Mindestbestand, „Nachkaufen“, Einbuchen nach dem Einkauf.
 */

export { useLists as useShoppingLists } from './data/hooks';
export type { ShoppingListRow };

/**
 * Vorlagen des Einkaufs anlegen, falls der Haushalt noch nie welche hatte (Kategorien, Prioritäten, erste Liste).
 * Feste IDs: unschädlich, wenn der Einkauf es auf einem anderen Gerät schon getan hat.
 */
export function ensureShoppingBasics(db: HomebaseDB, ctx: HouseholdContext, now = new Date()) {
  return ensureShoppingDefaults(db, ctx, now);
}

/** Nicht gelöschte Listen in ihrer Reihenfolge (wie in der Listen-Übersicht) */
export function sortedActiveLists(rows: readonly ShoppingListRow[]): ShoppingListRow[] {
  return rows
    .filter((l) => !l.deleted_at)
    .sort((a, b) => a.sort_order - b.sort_order || a.created_at.localeCompare(b.created_at));
}

async function householdLists(db: HomebaseDB, householdId: string): Promise<ShoppingListRow[]> {
  return sortedActiveLists((await db.rows('shopping_lists').where('household_id').equals(householdId).toArray()) as ShoppingListRow[]);
}

/**
 * Welche Liste gilt? Die gewünschte, wenn es sie noch gibt; sonst die erste Liste (Wunsch des Nutzers, 2026-12-17:
 * eine gelöschte Ziel-Liste führt auf die erste Liste, nicht ins Leere). Ohne jede Liste: null.
 */
export function effectiveList(lists: readonly ShoppingListRow[], wanted: string | null | undefined): ShoppingListRow | null {
  const active = sortedActiveLists(lists);
  return (wanted ? active.find((l) => l.id === wanted) : undefined) ?? active[0] ?? null;
}

/**
 * Zuletzt benutzte Liste: die, auf der zuletzt etwas eingetragen wurde (gilt auf allen Geräten gleich,
 * weil es aus den Daten kommt und nicht aus dem Gerät). Ohne Einträge: die erste Liste.
 */
export async function lastUsedListId(db: HomebaseDB, householdId: string): Promise<string | null> {
  const lists = await householdLists(db, householdId);
  const active = new Set(lists.map((l) => l.id));
  const entries = (await db.rows('shopping_list_entries').where('household_id').equals(householdId).toArray()) as ShoppingEntryRow[];
  let latest: ShoppingEntryRow | undefined;
  for (const e of entries) {
    if (!active.has(e.list_id)) continue;
    if (!latest || e.created_at > latest.created_at) latest = e;
  }
  return latest?.list_id ?? lists[0]?.id ?? null;
}

export type PutOnListResult = {
  /** added = neu eingetragen, exists = stand dort schon offen (nichts geändert) */
  status: 'added' | 'exists';
  entryId: string;
  listId: string;
  listName: string;
};

/**
 * Artikel auf eine Liste setzen, ohne Menge (Entscheidung B, 2026-12-17; nimmt höchstens die übliche Menge des
 * Artikels). Steht er dort schon offen, passiert nichts (nie doppelt). Gibt es die Liste nicht mehr, nimmt er die
 * erste Liste; gibt es gar keine, wird die erste angelegt.
 */
export async function putOnList(
  db: HomebaseDB,
  ctx: HouseholdContext,
  itemName: string,
  wantedListId: string | null,
  now = new Date(),
): Promise<PutOnListResult | null> {
  let list = effectiveList(await householdLists(db, ctx.householdId), wantedListId);
  if (!list) {
    await ensureShoppingDefaults(db, ctx, now);
    list = effectiveList(await householdLists(db, ctx.householdId), wantedListId);
  }
  // Alle Listen gelöscht (die Vorlage legt nur beim allerersten Mal eine an): neue erste Liste, damit nichts verloren geht
  if (!list) list = await createList(db, ctx, t('shopping.defaultListName'), now);
  const result = await addToList(db, ctx, list.id, { name: itemName, quantity: null, unit: null }, now);
  if (result.status === 'empty') return null;
  return { status: result.status === 'added' ? 'added' : 'exists', entryId: result.entry.id, listId: list.id, listName: list.name };
}

/** „Rückgängig“ nach putOnList (nur für status 'added') */
export function undoPutOnList(db: HomebaseDB, entryId: string, now = new Date()) {
  return removeEntry(db, entryId, now);
}
