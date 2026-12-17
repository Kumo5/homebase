import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { parseQuickInput } from '@/shared/catalog/quickInput';
import { renameItem } from '@/shared/catalog/repository';
import { catalogTables, type ItemRow } from '@/shared/catalog/tables';
import { HomebaseDB } from '@/shared/db/database';
import { createList, deleteList } from '@/modules/shopping/data/repository';
import { shoppingTables, type ShoppingEntryRow, type ShoppingListRow } from '@/modules/shopping/data/tables';
import { effectiveList, lastUsedListId, putOnList } from '@/modules/shopping/api';
import {
  addFallenBelow,
  belowSnapshot,
  countedAmount,
  isBelow,
  minimumFor,
  minimumId,
  removeMinimum,
  repairMergedMinimums,
  setMinimum,
  suggestedUnit,
  undoRestockAdditions,
  withRestockCheck,
} from './minimums';
import { addStock, bookPurchases, knownPantryItemIds, markUsedUp, takeOne, unbookPurchases, updateStock } from './repository';
import { pantryTables, type MinimumRow, type StockRow } from './tables';
import { belowMinimum } from './views';

const USER = '11111111-1111-4111-8111-111111111111';
const HOUSEHOLD = '22222222-2222-4222-8222-222222222222';
const ctx = { userId: USER, householdId: HOUSEHOLD };
const tables = [...catalogTables, ...shoppingTables, ...pantryTables];

let counter = 0;
const openDbs: HomebaseDB[] = [];
function openDb() {
  const db = new HomebaseDB(`minimum-test-${++counter}`, tables);
  openDbs.push(db);
  return db;
}
afterEach(async () => {
  for (const db of openDbs.splice(0)) {
    db.close();
    await db.delete();
  }
});

const at = (minute: number) => new Date(Date.UTC(2026, 11, 17, 12, minute));
const row = (quantity: number | null, unit: string | null) => ({ quantity, unit, deleted_at: null });

async function entries(db: HomebaseDB) {
  return ((await db.rows('shopping_list_entries').toArray()) as ShoppingEntryRow[]).filter((e) => !e.deleted_at);
}
async function add(db: HomebaseDB, text: string, minute = 0) {
  const result = await addStock(db, ctx, parseQuickInput(text), undefined, at(minute));
  return result!;
}

describe('Umrechnung und Mindestbestand', () => {
  it('rechnet g↔kg und ml↔l um, andere Einheiten nur gleich', () => {
    expect(countedAmount([row(500, 'g'), row(1, 'kg')], { unit: 'kg' })).toBe(1.5);
    expect(countedAmount([row(0.5, 'l'), row(250, 'ml')], { unit: 'ml' })).toBe(750);
    expect(countedAmount([row(2, 'Dose'), row(1, 'Packung')], { unit: 'Dose' })).toBe(2);
    expect(countedAmount([row(500, 'g')], { unit: 'l' })).toBe(0);
  });

  it('Posten ohne Menge zählt als 1 Stück, aber nicht bei Gewicht', () => {
    expect(countedAmount([row(null, null), row(2, null)], { unit: null })).toBe(3);
    expect(countedAmount([row(null, null)], { unit: 'kg' })).toBe(0);
  });

  it('unter Mindestbestand: 500 g bei 1 kg ja, 1000 g nein', () => {
    expect(isBelow([row(500, 'g')], { quantity: 1, unit: 'kg', deleted_at: null })).toBe(true);
    expect(isBelow([row(1000, 'g')], { quantity: 1, unit: 'kg', deleted_at: null })).toBe(false);
    expect(isBelow([], null)).toBe(false);
  });

  it('neuer Mindestbestand übernimmt die Einheit der Posten (g → kg)', () => {
    expect(suggestedUnit([{ unit: 'g', deleted_at: null, created_at: 'a' }])).toBe('kg');
    expect(suggestedUnit([{ unit: 'Dose', deleted_at: null, created_at: 'a' }])).toBe('Dose');
    expect(suggestedUnit([])).toBeNull();
  });
});

describe('Ziel-Liste', () => {
  it('gelöschte Ziel-Liste → erste Liste', async () => {
    const db = openDb();
    const first = await createList(db, ctx, 'Wocheneinkauf', at(0));
    const second = await createList(db, ctx, 'Drogerie', at(1));
    await deleteList(db, second.id, at(2));
    const lists = (await db.rows('shopping_lists').toArray()) as ShoppingListRow[];
    expect(effectiveList(lists, second.id)?.id).toBe(first.id);
    expect(effectiveList(lists, null)?.id).toBe(first.id);
    const result = await putOnList(db, ctx, 'Milch', second.id, at(3));
    expect(result?.listId).toBe(first.id);
  });

  it('ohne jede Liste wird die erste angelegt; zweimal → nicht doppelt', async () => {
    const db = openDb();
    const a = await putOnList(db, ctx, 'Milch', null, at(0));
    const b = await putOnList(db, ctx, 'milch', null, at(1));
    expect(a?.status).toBe('added');
    expect(b?.status).toBe('exists');
    expect(await entries(db)).toHaveLength(1);
  });

  it('alle Listen gelöscht → neue erste Liste, nichts geht verloren', async () => {
    const db = openDb();
    const only = await createList(db, ctx, 'Einkauf', at(0));
    await deleteList(db, only.id, at(1));
    const result = await putOnList(db, ctx, 'Milch', only.id, at(2));
    expect(result?.status).toBe('added');
    expect(result?.listId).not.toBe(only.id);
    expect(await entries(db)).toHaveLength(1);
  });

  it('vergessener Artikel kommt beim Unterschreiten nicht wieder auf die Liste', async () => {
    const db = openDb();
    await createList(db, ctx, 'Einkauf', at(0));
    const { stock, item } = await add(db, '1 Senf', 1);
    await setMinimum(db, ctx, item.id, { quantity: 1, unit: null, targetListId: null }, at(2));
    await db.rows('items').update(item.id, { deleted_at: at(3).toISOString() });
    const r = await withRestockCheck(db, ctx, [item.id], () => markUsedUp(db, stock.id, at(4)), at(4));
    expect(r.added).toHaveLength(0);
  });

  it('zuletzt benutzte Liste = Liste des neuesten Eintrags', async () => {
    const db = openDb();
    const first = await createList(db, ctx, 'Wocheneinkauf', at(0));
    const second = await createList(db, ctx, 'Drogerie', at(1));
    expect(await lastUsedListId(db, HOUSEHOLD)).toBe(first.id);
    await putOnList(db, ctx, 'Zahnpasta', second.id, at(2));
    expect(await lastUsedListId(db, HOUSEHOLD)).toBe(second.id);
    await deleteList(db, second.id, at(3));
    expect(await lastUsedListId(db, HOUSEHOLD)).toBe(first.id);
  });
});

describe('Unterschreiten → Einkaufsliste', () => {
  it('−1 unter den Mindestbestand trägt einmal ein, Rückgängig entfernt', async () => {
    const db = openDb();
    const list = await createList(db, ctx, 'Einkauf', at(0));
    const { stock, item } = await add(db, '2 Joghurt', 1);
    await setMinimum(db, ctx, item.id, { quantity: 2, unit: null, targetListId: list.id }, at(2));

    const first = await withRestockCheck(db, ctx, [item.id], () => takeOne(db, stock.id, at(3)), at(3));
    expect(first.added).toHaveLength(1);
    expect(first.added[0]!.listName).toBe('Einkauf');
    expect((await entries(db))[0]!.quantity).toBeNull();

    // schon darunter: erneutes −1 trägt nichts mehr ein
    const second = await withRestockCheck(db, ctx, [item.id], () => takeOne(db, stock.id, at(4)), at(4));
    expect(second.added).toHaveLength(0);
    expect(await entries(db)).toHaveLength(1);

    await undoRestockAdditions(db, first.added, at(5));
    expect(await entries(db)).toHaveLength(0);
  });

  it('Aufgebraucht und neue Menge lösen aus, über dem Mindestbestand nicht', async () => {
    const db = openDb();
    await createList(db, ctx, 'Einkauf', at(0));
    const { stock, item } = await add(db, '1 kg Mehl', 1);
    await setMinimum(db, ctx, item.id, { quantity: 500, unit: 'g', targetListId: null }, at(2));
    const keep = await withRestockCheck(db, ctx, [item.id], () => updateStock(db, stock.id, { quantity: 0.6 }, at(3)), at(3));
    expect(keep.added).toHaveLength(0);
    const fall = await withRestockCheck(db, ctx, [item.id], () => markUsedUp(db, stock.id, at(4)), at(4));
    expect(fall.added).toHaveLength(1);
  });

  it('neu gesetzter Mindestbestand über dem Vorrat trägt ein', async () => {
    const db = openDb();
    await createList(db, ctx, 'Einkauf', at(0));
    const { item } = await add(db, '1 Butter', 1);
    const before = await belowSnapshot(db, HOUSEHOLD, [item.id]);
    await setMinimum(db, ctx, item.id, { quantity: 2, unit: null, targetListId: null }, at(2));
    expect(await addFallenBelow(db, ctx, before, at(2))).toHaveLength(1);
  });

  it('steht schon offen auf der Liste → kein zweiter Eintrag', async () => {
    const db = openDb();
    const list = await createList(db, ctx, 'Einkauf', at(0));
    const { stock, item } = await add(db, '1 Milch', 1);
    await putOnList(db, ctx, 'Milch', list.id, at(2));
    await setMinimum(db, ctx, item.id, { quantity: 1, unit: null, targetListId: list.id }, at(3));
    const r = await withRestockCheck(db, ctx, [item.id], () => markUsedUp(db, stock.id, at(4)), at(4));
    expect(r.added).toHaveLength(0);
    expect(await entries(db)).toHaveLength(1);
  });

  it('Filter „Nachkaufen“ zeigt auch Artikel ohne Posten', async () => {
    const db = openDb();
    const { stock, item } = await add(db, '1 Reis', 1);
    await setMinimum(db, ctx, item.id, { quantity: 1, unit: null, targetListId: null }, at(2));
    await markUsedUp(db, stock.id, at(3));
    const result = belowMinimum(
      (await db.rows('pantry_minimums').toArray()) as MinimumRow[],
      (await db.rows('pantry_stock').toArray()) as StockRow[],
      (await db.rows('items').toArray()) as ItemRow[],
    );
    expect(result.map((r) => [r.name, r.have, r.need])).toEqual([['Reis', '0', '1']]);
  });
});

describe('Mindestbestand speichern', () => {
  it('feste ID, Entfernen und Wiederbeleben treffen dieselbe Zeile', async () => {
    const db = openDb();
    const { item } = await add(db, 'Salz', 0);
    const a = await setMinimum(db, ctx, item.id, { quantity: 1, unit: 'Stück', targetListId: null }, at(1));
    expect(a.id).toBe(minimumId(HOUSEHOLD, item.id));
    expect(a.unit).toBeNull();
    await removeMinimum(db, HOUSEHOLD, item.id, at(2));
    expect(await minimumFor(db, HOUSEHOLD, item.id)).toBeNull();
    await setMinimum(db, ctx, item.id, { quantity: 3, unit: null, targetListId: null }, at(3));
    expect((await minimumFor(db, HOUSEHOLD, item.id))?.quantity).toBe(3);
    expect(await db.rows('pantry_minimums').count()).toBe(1);
  });

  it('Umbenennen: Mindestbestand zieht zum neuen Artikel, vorhandener bleibt', async () => {
    const db = openDb();
    const { item: old } = await add(db, 'Hafermilk', 0);
    await setMinimum(db, ctx, old.id, { quantity: 2, unit: 'l', targetListId: null }, at(1));
    await renameItem(db, ctx, old.id, 'Hafermilch', at(2));
    expect(await repairMergedMinimums(db, ctx, at(3))).toBe(1);
    const items = (await db.rows('items').toArray()) as ItemRow[];
    const target = items.find((i) => i.name === 'Hafermilch' && !i.merged_into)!;
    expect((await minimumFor(db, HOUSEHOLD, target.id))?.unit).toBe('l');
    expect(await minimumFor(db, HOUSEHOLD, old.id)).toBeNull();
    // ein zweiter Lauf ändert nichts
    expect(await repairMergedMinimums(db, ctx, at(4))).toBe(0);
  });
});

describe('Einbuchen nach dem Einkauf', () => {
  it('legt Posten mit Menge vom Eintrag an, Rückgängig entfernt sie', async () => {
    const db = openDb();
    const { item } = await add(db, 'Nudeln', 0);
    const ids = await bookPurchases(db, ctx, [{ itemId: item.id, quantity: 500, unit: 'g', locationId: null }], at(1));
    const rows = (await db.rows('pantry_stock').toArray()) as StockRow[];
    expect(rows.find((r) => r.id === ids[0])).toMatchObject({ quantity: 500, unit: 'g' });
    await unbookPurchases(db, ids, at(2));
    expect(((await db.rows('pantry_stock').toArray()) as StockRow[]).find((r) => r.id === ids[0])?.deleted_at).toBeTruthy();
  });

  it('vorausgewählt nur, was schon im Vorrat war oder einen Mindestbestand hat', async () => {
    const db = openDb();
    const { item: inPantry, stock } = await add(db, 'Eier', 0);
    await markUsedUp(db, stock.id, at(1));
    const { item: withMin } = await add(db, 'Öl', 2);
    await markUsedUp(db, (await db.rows('pantry_stock').toArray()).find((s) => (s as StockRow).item_id === withMin.id)!.id, at(3));
    const known = await knownPantryItemIds(db, HOUSEHOLD);
    expect(known.has(inPantry.id)).toBe(true);
    expect(known.has(withMin.id)).toBe(true);
    expect(known.has('unbekannt')).toBe(false);
  });
});
