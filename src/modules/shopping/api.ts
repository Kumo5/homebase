import type { HouseholdContext } from '@/shared/catalog/repository';
import type { HomebaseDB } from '@/shared/db/database';
import { t } from '@/shared/i18n';
import { itemId } from '@/shared/catalog/ids';
import { nameKey } from '@/shared/catalog/names';
import type { Unit } from '@/shared/catalog/units';
import { addToList, createList, ensureShoppingDefaults, removeEntry, updateEntry } from './data/repository';
import type { ShoppingEntryRow, ShoppingListRow } from './data/tables';

/**
 * Öffentliche Schnittstelle des Einkaufs für andere Module (Regel: Module importieren voneinander nur api.ts).
 * Erster Nutzer: Vorrat (Phase 4b) – Mindestbestand, „Nachkaufen“, Einbuchen nach dem Einkauf.
 */

export { useLists as useShoppingLists } from './data/hooks';
/** Artikel umbenennen (Umzug) und Einkaufseinträge gleich mitnehmen; der Vorrat hängt seine Posten selbst um */
export { renameItemEverywhere as renameCatalogItem } from './data/merge';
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

/** Menge, die auf die Liste soll (z. B. fehlende Menge zum Mindestbestand); unit null = Stück/ohne Einheit */
export type ListAmount = { quantity: number; unit: string | null };

export type PutOnListResult = {
  /**
   * added = neu eingetragen; raised = stand schon offen dort, Menge wurde erhöht; exists = stand schon offen dort,
   * nichts geändert (nie doppelt, Menge nie verringert)
   */
  status: 'added' | 'raised' | 'exists';
  entryId: string;
  listId: string;
  listName: string;
  /** Menge, die jetzt auf der Liste steht (null = ohne Menge) */
  quantity: number | null;
  unit: string | null;
  /** nur bei raised: vorherige Menge (für „Rückgängig“) */
  previous?: { quantity: number | null; unit: string | null };
};

const sameUnit = (a: string | null | undefined, b: string | null | undefined) =>
  (a && a !== 'Stück' ? a : null) === (b && b !== 'Stück' ? b : null);

/**
 * Artikel auf eine Liste setzen. Ohne `amount` ohne Menge (Entscheidung B, 2026-12-17; nimmt höchstens die übliche
 * Menge des Artikels). Mit `amount` (Phase 4c, fehlende Menge): neu mit dieser Menge; steht der Artikel schon offen
 * dort, wird seine Menge auf `amount` **erhöht, nie verringert** (nur bei gleicher Einheit oder ohne Menge).
 * `onlyRaise`: nichts neu eintragen, nur eine offene Menge erhöhen. Nie doppelt. Gibt es die Liste nicht mehr,
 * nimmt er die erste Liste; gibt es gar keine, wird die erste angelegt.
 */
export async function putOnList(
  db: HomebaseDB,
  ctx: HouseholdContext,
  itemName: string,
  wantedListId: string | null,
  now = new Date(),
  options: { amount?: ListAmount | null; onlyRaise?: boolean } = {},
): Promise<PutOnListResult | null> {
  let list = effectiveList(await householdLists(db, ctx.householdId), wantedListId);
  if (!list) {
    if (options.onlyRaise) return null;
    await ensureShoppingDefaults(db, ctx, now);
    list = effectiveList(await householdLists(db, ctx.householdId), wantedListId);
  }
  // Alle Listen gelöscht (die Vorlage legt nur beim allerersten Mal eine an): neue erste Liste, damit nichts verloren geht
  if (!list) list = await createList(db, ctx, t('shopping.defaultListName'), now);
  const base = { listId: list.id, listName: list.name };
  const amount = options.amount && options.amount.quantity > 0 ? options.amount : null;

  // Offener Eintrag dieses Artikels auf der Liste? (gleiche Suche wie beim Eintippen)
  const id = itemId(ctx.householdId, nameKey(itemName));
  const open = ((await db.rows('shopping_list_entries').where('list_id').equals(list.id).toArray()) as ShoppingEntryRow[]).find(
    (e) => !e.deleted_at && !e.checked_at && e.item_id === id,
  );
  if (open) {
    const unchanged = { ...base, status: 'exists' as const, entryId: open.id, quantity: open.quantity, unit: open.unit };
    if (!amount) return unchanged;
    const raise = open.quantity == null || (sameUnit(open.unit, amount.unit) && open.quantity < amount.quantity);
    if (!raise) return unchanged;
    const unit = amount.unit && amount.unit !== 'Stück' ? amount.unit : null;
    await updateEntry(db, open.id, { quantity: amount.quantity, unit }, now);
    return {
      ...base,
      status: 'raised',
      entryId: open.id,
      quantity: amount.quantity,
      unit,
      previous: { quantity: open.quantity, unit: open.unit },
    };
  }
  if (options.onlyRaise) return null;
  const input = { name: itemName, quantity: amount?.quantity ?? null, unit: (amount?.unit && amount.unit !== 'Stück' ? amount.unit : null) as Unit | null };
  const result = await addToList(db, ctx, list.id, input, now);
  if (result.status === 'empty') return null;
  return {
    ...base,
    status: result.status === 'added' ? 'added' : 'exists',
    entryId: result.entry.id,
    quantity: result.entry.quantity,
    unit: result.entry.unit,
  };
}

/** „Rückgängig“ nach putOnList: neu Eingetragenes entfernen, erhöhte Menge zurücksetzen, sonst nichts */
export async function undoPutOnList(db: HomebaseDB, result: PutOnListResult, now = new Date()) {
  if (result.status === 'added') await removeEntry(db, result.entryId, now);
  if (result.status === 'raised' && result.previous) await updateEntry(db, result.entryId, result.previous, now);
}
