import { resolveMergedItem, type HouseholdContext } from '@/shared/catalog/repository';
import type { ItemRow } from '@/shared/catalog/tables';
import type { HomebaseDB } from '@/shared/db/database';
import { t } from '@/shared/i18n';
import { itemId } from '@/shared/catalog/ids';
import { nameKey } from '@/shared/catalog/names';
import { compareAmounts, unitBase, type Unit } from '@/shared/catalog/units';
import { addToList, createList, ensureShoppingDefaults, removeEntry, updateEntry } from './data/repository';
import type { ShoppingEntryRow, ShoppingListRow } from './data/tables';

/**
 * Öffentliche Schnittstelle des Einkaufs für andere Module (Regel: Module importieren voneinander nur api.ts).
 * Erster Nutzer: Vorrat (Phase 4b) – Mindestbestand, „Nachkaufen“, Einbuchen nach dem Einkauf.
 */

export { useLists as useShoppingLists } from './data/hooks';
/** Artikel umbenennen (Umzug) und Einkaufseinträge gleich mitnehmen; der Vorrat hängt seine Posten selbst um */
export { renameItemEverywhere as renameCatalogItem } from './data/merge';
export { inAddQueue } from './data/addQueue';
export type { ShoppingEntryRow, ShoppingListRow };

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

/** Es gibt keine Liste: Vorlagen anlegen, notfalls eine neue erste Liste */
async function firstList(db: HomebaseDB, ctx: HouseholdContext, wantedListId: string | null, now: Date): Promise<ShoppingListRow> {
  await ensureShoppingDefaults(db, ctx, now);
  const list = effectiveList(await householdLists(db, ctx.householdId), wantedListId);
  // Alle Listen gelöscht (die Vorlage legt nur beim allerersten Mal eine an): neue erste Liste, damit nichts verloren geht
  return list ?? (await createList(db, ctx, t('shopping.defaultListName'), now));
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


/**
 * Artikel auf eine Liste setzen. Ohne `amount` ohne Menge (Entscheidung B, 2026-12-17; nimmt höchstens die übliche
 * Menge des Artikels). Mit `amount` (Phase 4c, fehlende Menge): neu mit dieser Menge; steht der Artikel schon offen
 * dort, wird seine Menge auf `amount` **erhöht, nie verringert** (bei umrechenbarer Einheit oder ohne Menge).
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
  const existing = effectiveList(await householdLists(db, ctx.householdId), wantedListId);
  if (!existing && options.onlyRaise) return null;
  const list = existing ?? (await firstList(db, ctx, wantedListId, now));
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
    // g↔kg und ml↔l werden verglichen (500 g → 1 kg), andere Einheiten nur mit sich selbst
    const raise = open.quantity == null || (compareAmounts({ quantity: open.quantity, unit: open.unit }, amount) ?? 0) < 0;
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

/** „Rückgängig“ nach putOnList: neu Eingetragenes entfernen, erhöhte Menge zurücksetzen. Was inzwischen jemand geändert hat, bleibt. */
export async function undoPutOnList(db: HomebaseDB, result: PutOnListResult, now = new Date()) {
  const entry = (await db.rows('shopping_list_entries').get(result.entryId)) as ShoppingEntryRow | undefined;
  if (!entry || entry.deleted_at || entry.checked_at || entry.quantity !== result.quantity || entry.unit !== result.unit) return;
  // Inzwischen hängt der Bedarf eines Gerichts daran: Der Eintrag bleibt
  if (result.status === 'added' && !entry.note) await removeEntry(db, result.entryId, now);
  if (result.status === 'raised' && result.previous) await updateEntry(db, result.entryId, result.previous, now);
}

// ------------------------------------------------------------------------------------------------ Dazuzählen (Rezepte)

/** Listen und alles, was darauf steht, auch Abgehaktes, solange der Einkauf nicht abgeschlossen ist */
export async function readShopping(db: HomebaseDB, householdId: string): Promise<{ lists: ShoppingListRow[]; entries: ShoppingEntryRow[] }> {
  const lists = await householdLists(db, householdId);
  const active = new Set(lists.map((l) => l.id));
  const rows = (await db.rows('shopping_list_entries').where('household_id').equals(householdId).toArray()) as ShoppingEntryRow[];
  return { lists, entries: rows.filter((e) => !e.deleted_at && active.has(e.list_id)) };
}

export type ListTopUp = {
  itemId: string;
  name: string;
  /** null = nur der Artikel, wirklich ohne Menge */
  amount: ListAmount | null;
  /**
   * Notizen, wenn sich die Menge nicht eintragen lässt (offener Eintrag in anderer Einheit). `owner` sagt, wofür („Für „Suppe“:“):
   * Eine frühere Notiz desselben Gerichts wird ersetzt, die anderer Gerichte und Selbstgeschriebenes bleiben.
   */
  notes: readonly { owner: string; text: string }[];
  /** Kommt `amount` auf die Liste: Was wird aus einem Teil der bisherigen Notiz? null = fällt weg, sonst stünde der Bedarf doppelt da */
  settle?: (notePart: string) => string | null;
};

type EntryAmount = Pick<ShoppingEntryRow, 'quantity' | 'unit' | 'note'>;
/** before null = neu eingetragen */
export type ListTopUpResult = { entryId: string; before: EntryAmount | null; after: EntryAmount };

const ENTRY_NOTE_MAX = 200;
const ENTRY_QUANTITY_MAX = 100000;
const amountOf = ({ quantity, unit, note }: ShoppingEntryRow): EntryAmount => ({ quantity, unit, note });

export const NOTE_SEPARATOR = ' · ';
const settleNotes = (note: string | null, settle: ListTopUp['settle']): Partial<EntryAmount> => {
  if (!note || !settle) return {};
  const next = note.split(NOTE_SEPARATOR).flatMap((part) => settle(part) ?? []).join(NOTE_SEPARATOR);
  return next === note ? {} : { note: next || null };
};
/** Notizen ersetzen oder anhängen; was nicht mehr in die Zeile passt, lässt sie, wie sie ist */
const withNotes = (start: string, notes: ListTopUp['notes']): string =>
  notes.reduce((note, { owner, text }) => {
    const others = note.split(NOTE_SEPARATOR).filter((part) => part && !part.startsWith(`${owner} `));
    const next = [...others, `${owner} ${text}`].join(NOTE_SEPARATOR);
    return [...next].length <= ENTRY_NOTE_MAX ? next : note;
  }, start);

function topUp(open: ShoppingEntryRow, { amount, notes, settle }: ListTopUp): Partial<EntryAmount> {
  if (amount && open.quantity == null) return { quantity: Math.min(amount.quantity, ENTRY_QUANTITY_MAX), unit: amount.unit, ...settleNotes(open.note, settle) };
  if (amount && open.quantity != null) {
    const mine = unitBase(open.unit);
    const more = unitBase(amount.unit);
    if (mine.dim === more.dim) {
      const sum = open.quantity + (amount.quantity * more.factor) / mine.factor;
      return { quantity: Math.min(Math.round(sum * 1000) / 1000, ENTRY_QUANTITY_MAX), ...settleNotes(open.note, settle) };
    }
  }
  const joined = withNotes(open.note ?? '', notes);
  return joined !== (open.note ?? '') ? { note: joined } : {};
}

/**
 * Fehlende Mengen dazuzählen (anders als putOnList, das nur auf eine Menge erhöht). Steht der Artikel schon offen auf einer
 * Liste, kommt die Menge dort dazu: zuerst auf der gewählten, sonst dort, wo er steht. Ein Eintrag ohne Menge bekommt sie, in
 * anderer Einheit bleibt er und bekommt eine Notiz. Abgehaktes wird nie geändert. Der Aufrufer sorgt für eine Transaktion.
 */
export async function topUpLists(
  db: HomebaseDB,
  ctx: HouseholdContext,
  wanted: readonly ListTopUp[],
  listId: string | null,
  now = new Date(),
): Promise<ListTopUpResult[]> {
  if (!wanted.length) return [];
  const known = await readShopping(db, ctx.householdId);
  const list = effectiveList(known.lists, listId) ?? (await firstList(db, ctx, listId, now));
  const order = [list.id, ...known.lists.map((l) => l.id).filter((id) => id !== list.id)];
  const items = (await db.rows('items').where('household_id').equals(ctx.householdId).toArray()) as ItemRow[];
  const byId = new Map(items.map((i) => [i.id, i]));
  const results: ListTopUpResult[] = [];
  for (const want of wanted) {
    const { itemId: id, name, amount, notes } = want;
    const open = known.entries
      .filter((e) => !e.checked_at && resolveMergedItem(e.item_id, byId) === id)
      .sort((a, b) => order.indexOf(a.list_id) - order.indexOf(b.list_id))[0];
    if (open) {
      const patch = topUp(open, want);
      if (!Object.keys(patch).length) continue;
      await updateEntry(db, open.id, patch, now);
      results.push({ entryId: open.id, before: amountOf(open), after: { ...amountOf(open), ...patch } });
      continue;
    }
    const input = { name, quantity: amount ? Math.min(amount.quantity, ENTRY_QUANTITY_MAX) : null, unit: (amount?.unit ?? null) as Unit | null };
    const added = await addToList(db, ctx, list.id, input, now, { note: amount ? null : withNotes('', notes) || null });
    if (added.status === 'added') results.push({ entryId: added.entry.id, before: null, after: amountOf(added.entry) });
  }
  return results;
}

/** „Rückgängig“ nach topUpLists. Was inzwischen jemand geändert, abgehakt oder entfernt hat, bleibt, wie es ist. */
export async function undoTopUpLists(db: HomebaseDB, results: readonly ListTopUpResult[], now = new Date()) {
  for (const { entryId, before, after } of results) {
    const entry = (await db.rows('shopping_list_entries').get(entryId)) as ShoppingEntryRow | undefined;
    if (!entry || entry.deleted_at || entry.checked_at) continue;
    if (entry.quantity !== after.quantity || entry.unit !== after.unit || entry.note !== after.note) continue;
    if (before) await updateEntry(db, entryId, before, now);
    else await removeEntry(db, entryId, now);
  }
}
