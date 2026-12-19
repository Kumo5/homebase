import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { parseQuickInput } from '@/shared/catalog/quickInput';
import { renameItem } from '@/shared/catalog/repository';
import { catalogTables, type ItemRow } from '@/shared/catalog/tables';
import { HomebaseDB } from '@/shared/db/database';
import { createList, deleteList } from '@/modules/shopping/data/repository';
import { shoppingTables, type ShoppingEntryRow, type ShoppingListRow } from '@/modules/shopping/data/tables';
import { effectiveList, lastUsedListId, putOnList, renameCatalogItem } from '@/modules/shopping/api';
import { repairMergedStock } from './views';
import {
  addFallenBelow,
  addStockWithRestockCheck,
  minimumUnitFor,
  mismatchedUnit,
  readableAmount,
  buyAgainItems,
  belowSnapshot,
  countedAmount,
  isBelow,
  minimumFor,
  missingAmount,
  minimumId,
  removeMinimum,
  repairMergedMinimums,
  setMinimum,
  suggestedUnit,
  undoRestockAdditions,
  withRestockCheck,
} from './minimums';
import { restAfter } from './repository';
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
    // fehlende Menge (4c): 2 − 1 = 1 Stück
    expect((await entries(db))[0]).toMatchObject({ quantity: 1, unit: null });

    // schon darunter, jetzt fehlt mehr: Menge des offenen Eintrags steigt, kein zweiter Eintrag
    const second = await withRestockCheck(db, ctx, [item.id], () => takeOne(db, stock.id, at(4)), at(4));
    expect(second.added.map((a) => a.status)).toEqual(['raised']);
    expect(await entries(db)).toHaveLength(1);
    expect((await entries(db))[0]!.quantity).toBe(2);

    // Rückgängig setzt die Menge zurück, dann entfernt es den Eintrag
    await undoRestockAdditions(db, second.added, at(5));
    expect((await entries(db))[0]!.quantity).toBe(1);
    await undoRestockAdditions(db, first.added, at(6));
    expect(await entries(db)).toHaveLength(0);
  });

  it('Beispiel des Nutzers: 3 Packungen Milch, 1 da → 2 Packungen; noch eine weg → 3 Packungen', async () => {
    const db = openDb();
    const list = await createList(db, ctx, 'Einkauf', at(0));
    const a = await add(db, '1 Packung Milch', 1);
    const b = await add(db, '1 Packung Milch', 2);
    // Mindestbestand setzen, während nur 2 da sind: 3 − 2 = 1
    const set = await withRestockCheck(db, ctx, [a.item.id], () =>
      setMinimum(db, ctx, a.item.id, { quantity: 3, unit: 'Packung', targetListId: list.id }, at(3)), at(3));
    expect(set.added[0]).toMatchObject({ status: 'added', quantity: 1, unit: 'Packung' });
    // eine verbraucht: 1 da → 2 Packungen
    const used = await withRestockCheck(db, ctx, [a.item.id], () => markUsedUp(db, b.stock.id, at(4)), at(4));
    expect(used.added[0]).toMatchObject({ status: 'raised', quantity: 2, unit: 'Packung' });
    // noch eine verbraucht → 3 Packungen
    await withRestockCheck(db, ctx, [a.item.id], () => markUsedUp(db, a.stock.id, at(5)), at(5));
    expect(await entries(db)).toHaveLength(1);
    expect((await entries(db))[0]).toMatchObject({ quantity: 3, unit: 'Packung' });
  });

  it('nie verringern: von Hand höhere Menge bleibt; Gewicht ohne Menge; krumm wird aufgerundet', async () => {
    const db = openDb();
    const list = await createList(db, ctx, 'Einkauf', at(0));
    await putOnList(db, ctx, 'Eier', list.id, at(1), { amount: { quantity: 10, unit: null } });
    const eggs = await add(db, '6 Eier', 2);
    await setMinimum(db, ctx, eggs.item.id, { quantity: 6, unit: null, targetListId: list.id }, at(3));
    const r = await withRestockCheck(db, ctx, [eggs.item.id], () => takeOne(db, eggs.stock.id, at(4)), at(4));
    expect(r.added).toHaveLength(0);
    expect((await entries(db)).find((e) => e.quantity === 10)).toBeTruthy();

    expect(missingAmount([{ quantity: 1.5, unit: null, deleted_at: null }], { quantity: 3, unit: null, deleted_at: null })).toEqual({ quantity: 2, unit: null });
    expect(missingAmount([{ quantity: 200, unit: 'g', deleted_at: null }], { quantity: 1, unit: 'kg', deleted_at: null })).toEqual({ quantity: 800, unit: 'g' });
    expect(missingAmount([{ quantity: null, unit: null, deleted_at: null }], { quantity: 4, unit: 'Stück', deleted_at: null })).toEqual({ quantity: 3, unit: null });
    expect(missingAmount([], { quantity: 2, unit: 'Glas', deleted_at: null })).toEqual({ quantity: 2, unit: 'Glas' });
  });

  it('Rückgängig nach dem Erhöhen setzt die alte Menge zurück; Nachkaufen mehrerer Artikel mit fehlender Menge', async () => {
    const db = openDb();
    const list = await createList(db, ctx, 'Einkauf', at(0));
    const milk = await add(db, '1 Packung Milch', 1);
    const rice = await add(db, 'Reis', 2);
    await setMinimum(db, ctx, milk.item.id, { quantity: 3, unit: 'Packung', targetListId: list.id }, at(3));
    await putOnList(db, ctx, 'Milch', list.id, at(4), { amount: { quantity: 1, unit: 'Packung' } });
    const { changed, unchanged } = await buyAgainItems(
      db,
      ctx,
      [
        { itemId: milk.item.id, name: 'Milch' },
        { itemId: rice.item.id, name: 'Reis' },
      ],
      list.id,
      null,
      at(5),
    );
    expect(unchanged).toHaveLength(0);
    expect(changed.map((c) => [c.itemName, c.status, c.quantity])).toEqual([
      ['Milch', 'raised', 2],
      ['Reis', 'added', null],
    ]);
    await undoRestockAdditions(db, changed, at(6));
    const left = await entries(db);
    expect(left).toHaveLength(1);
    expect(left[0]).toMatchObject({ quantity: 1, unit: 'Packung' });
  });

  it('Umbenennen aus dem Vorrat: Einkaufseintrag, Posten und Mindestbestand ziehen zum vorhandenen Artikel', async () => {
    const db = openDb();
    const list = await createList(db, ctx, 'Einkauf', at(0));
    const a = await add(db, '2 Vollmilch', 1);
    const b = await add(db, 'H-Milch', 2);
    await setMinimum(db, ctx, a.item.id, { quantity: 2, unit: null, targetListId: list.id }, at(3));
    await putOnList(db, ctx, 'Vollmilch', list.id, at(4));
    const renamed = await renameCatalogItem(db, ctx, a.item.id, 'H-Milch', at(5));
    expect(renamed.status).toBe('moved');
    await repairMergedStock(db, HOUSEHOLD, at(6));
    await repairMergedMinimums(db, ctx, at(6));
    const stockRows = ((await db.rows('pantry_stock').toArray()) as StockRow[]).filter((r) => !r.deleted_at);
    expect(stockRows.every((r) => r.item_id === b.item.id)).toBe(true);
    expect(await minimumFor(db, HOUSEHOLD, b.item.id)).toMatchObject({ quantity: 2 });
    expect((await entries(db)).map((e) => e.item_id)).toEqual([b.item.id]);
  });

  it('Rest nach Abziehen (Bearbeiten-Blatt)', () => {
    expect(restAfter({ quantity: 1, unit: 'kg' }, 250, 'g')).toBe(0.75);
    expect(restAfter({ quantity: 500, unit: 'ml' }, 1, 'l')).toBe(0);
    expect(restAfter({ quantity: 3, unit: 'Dose' }, 1, 'Dose')).toBe(2);
    expect(restAfter({ quantity: 3, unit: 'Dose' }, 1, 'g')).toBeNull();
    expect(restAfter({ quantity: null, unit: null }, 1, null)).toBeNull();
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

  it('steht schon offen ohne Menge → Menge wird gesetzt, kein zweiter Eintrag', async () => {
    const db = openDb();
    const list = await createList(db, ctx, 'Einkauf', at(0));
    const { stock, item } = await add(db, '1 Milch', 1);
    await putOnList(db, ctx, 'Milch', list.id, at(2));
    await setMinimum(db, ctx, item.id, { quantity: 1, unit: null, targetListId: list.id }, at(3));
    const r = await withRestockCheck(db, ctx, [item.id], () => markUsedUp(db, stock.id, at(4)), at(4));
    expect(r.added.map((a) => a.status)).toEqual(['raised']);
    expect(await entries(db)).toHaveLength(1);
    expect((await entries(db))[0]!.quantity).toBe(1);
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

describe('Korrektur 2026-12-20: Prüfung bei allen Auslösern, Menge für alle Einheiten, Mitwachsen', () => {
  const save = (db: HomebaseDB, itemId: string, input: { quantity: number; unit: string | null }, minute: number) =>
    withRestockCheck(db, ctx, [itemId], () => setMinimum(db, ctx, itemId, { ...input, targetListId: null }, at(minute)), at(minute));
  const open = async (db: HomebaseDB) => (await entries(db)).filter((e) => !e.checked_at).map((e) => [e.quantity, e.unit]);

  it('Mindestbestand setzen, wenn schon zu wenig da ist: „2 kg Mehl“ sofort auf die Liste', async () => {
    const db = openDb();
    const mehl = await add(db, '1 kg Mehl');
    const { added } = await save(db, mehl.item.id, { quantity: 3, unit: 'kg' }, 1);
    expect(added).toHaveLength(1);
    expect(await open(db)).toEqual([[2, 'kg']]);
  });

  it('Mindestbestand ändern (z. B. Packung → kg) prüft neu, auch wenn vorher schon „zu wenig“ galt', async () => {
    const db = openDb();
    const mehl = await add(db, '2,5 kg Mehl');
    await setMinimum(db, ctx, mehl.item.id, { quantity: 3, unit: 'Packung', targetListId: null }, at(1)); // ohne Prüfung
    await save(db, mehl.item.id, { quantity: 3, unit: 'kg' }, 2);
    expect(await open(db)).toEqual([[500, 'g']]);
  });

  it('Posten anlegen und Menge ändern lösen ebenfalls aus', async () => {
    const db = openDb();
    const first = await add(db, '3 kg Mehl');
    await setMinimum(db, ctx, first.item.id, { quantity: 3, unit: 'kg', targetListId: null }, at(1));
    // Menge ändern: 3 kg → 1 kg
    await withRestockCheck(db, ctx, [first.item.id], () => updateStock(db, first.stock.id, { quantity: 1 }, at(2)), at(2));
    expect(await open(db)).toEqual([[2, 'kg']]);
    // Eintrag abgehakt; neuer Posten (noch immer zu wenig) → fehlende Menge wieder auf die Liste
    const db2 = openDb();
    const m = await add(db2, '1 Packung Nudeln');
    await setMinimum(db2, ctx, m.item.id, { quantity: 4, unit: 'Packung', targetListId: null }, at(1));
    await withRestockCheck(db2, ctx, [m.item.id], () => addStock(db2, ctx, parseQuickInput('1 Packung Nudeln'), undefined, at(2)), at(2));
    expect(await open(db2)).toEqual([[2, 'Packung']]);
  });

  it('Mitwachsen: „500 g Mehl“ → nach weiteren 500 g „1 kg Mehl“; nie verringern, kein zweiter Eintrag', async () => {
    const db = openDb();
    const mehl = await add(db, '3 kg Mehl');
    await setMinimum(db, ctx, mehl.item.id, { quantity: 3, unit: 'kg', targetListId: null }, at(1));
    const use = (q: number, minute: number) =>
      withRestockCheck(db, ctx, [mehl.item.id], () => updateStock(db, mehl.stock.id, { quantity: q }, at(minute)), at(minute));
    await use(2.5, 2);
    expect(await open(db)).toEqual([[500, 'g']]);
    const { added } = await use(2, 3);
    expect(added[0]).toMatchObject({ status: 'raised', quantity: 1, unit: 'kg' });
    expect(await open(db)).toEqual([[1, 'kg']]);
    await use(2.8, 4); // Nachgefüllt: fehlt weniger → Liste bleibt
    expect(await open(db)).toEqual([[1, 'kg']]);
  });

  it('Nur Notiz geändert: kein neuer Eintrag, wenn der alte bewusst entfernt wurde', async () => {
    const db = openDb();
    const mehl = await add(db, '1 kg Mehl');
    await save(db, mehl.item.id, { quantity: 3, unit: 'kg' }, 1);
    for (const e of await entries(db)) await db.rows('shopping_list_entries').update(e.id, { deleted_at: at(2).toISOString() });
    await withRestockCheck(db, ctx, [mehl.item.id], () => updateStock(db, mehl.stock.id, { note: 'Typ 405' }, at(3)), at(3));
    expect(await open(db)).toEqual([]);
  });
});

describe('Korrektur 2026-12-20: Eingabezeile, Anzeige, Einheiten-Hinweis', () => {
  it('Posten über die Eingabezeile: fehlt danach noch etwas, kommt die fehlende Menge auf die Liste', async () => {
    const db = openDb();
    const first = await add(db, '3 kg Mehl');
    await setMinimum(db, ctx, first.item.id, { quantity: 3, unit: 'kg', targetListId: null }, at(1));
    await markUsedUp(db, first.stock.id, at(2)); // ohne Prüfung: Liste bleibt leer
    const { added } = await addStockWithRestockCheck(db, ctx, parseQuickInput('1 kg Mehl'), undefined, at(3));
    expect(added[0]).toMatchObject({ status: 'added', quantity: 2, unit: 'kg' });
  });

  it('knapp unter 1 kg: „1 kg“ statt „1000 g“', () => {
    expect(readableAmount(0.9996, 'kg')).toEqual({ quantity: 1, unit: 'kg' });
    expect(readableAmount(0.25, 'l')).toEqual({ quantity: 250, unit: 'ml' });
    expect(readableAmount(1.5, 'kg')).toEqual({ quantity: 1.5, unit: 'kg' });
  });

  it('Einheiten-Hinweis: Packung vs. kg, Posten ohne Menge bei kg; g und kg passen', () => {
    expect(mismatchedUnit('kg', [{ unit: 'Packung', hasQuantity: true }])).toEqual({ unit: 'Packung', hasQuantity: true });
    expect(mismatchedUnit('kg', [{ unit: 'kg', hasQuantity: false }])).toEqual({ unit: 'kg', hasQuantity: false });
    expect(mismatchedUnit('kg', [{ unit: 'g', hasQuantity: true }])).toBeUndefined();
    expect(minimumUnitFor('g')).toBe('kg');
  });
});
