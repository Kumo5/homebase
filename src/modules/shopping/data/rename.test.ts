import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { defaultListId, itemId, presetCategoryId } from '@/shared/catalog/ids';
import { serverItemsMergeGuard } from '@/shared/catalog/mergeGuard';
import { capitalizeFirst } from '@/shared/catalog/names';
import { reorderWithSlots } from '@/shared/catalog/order';
import {
  activeCategories,
  createCategory,
  rememberItem,
  renameItem,
  reorderCategories,
  reorderItems,
  setItemFavorite,
} from '@/shared/catalog/repository';
import { catalogTables, type CategoryRow, type ItemRow } from '@/shared/catalog/tables';
import { HomebaseDB } from '@/shared/db/database';
import { createSyncEngine, checkUploadOrder } from '@/shared/sync/engine';
import { FakeServer } from '@/shared/sync/testing/fakeServer';
import type { SyncRow } from '@/shared/sync/types';
import { deleteCategory, restoreCategory } from './categories';
import { groupOpenEntries, toEntryViews } from './grouping';
import { renameItemEverywhere, repairMergedEntries, saveEntryEdit } from './merge';
import { addToList, createList, ensureShoppingDefaults, updateEntry } from './repository';
import { shoppingTables, type ShoppingEntryRow } from './tables';

const USER = '11111111-1111-4111-8111-111111111111';
const HOUSEHOLD = '22222222-2222-4222-8222-222222222222';
const ctx = { userId: USER, householdId: HOUSEHOLD };
const tables = [...catalogTables, ...shoppingTables];

let counter = 0;
const openDbs: HomebaseDB[] = [];
function openDb() {
  const db = new HomebaseDB(`rename-test-${++counter}`, tables);
  openDbs.push(db);
  return db;
}
afterEach(async () => {
  for (const db of openDbs.splice(0)) {
    db.close();
    await db.delete();
  }
});

/** Zeitpunkte weit auseinander, damit „später“ eindeutig ist */
const at = (minute: number) => new Date(Date.UTC(2026, 11, 14, 10, minute));

async function allItems(db: HomebaseDB) {
  return (await db.rows('items').toArray()) as ItemRow[];
}
async function allEntries(db: HomebaseDB) {
  return (await db.rows('shopping_list_entries').toArray()) as ShoppingEntryRow[];
}

// ------------------------------------------------------------------------------------------------ Hilfsregeln
describe('Großschreibung und Reihenfolge', () => {
  it('erster Buchstabe groß, aber nur wenn das erste Wort ganz klein ist', () => {
    expect(capitalizeFirst('kartoffeln')).toBe('Kartoffeln');
    expect(capitalizeFirst('äpfel rot')).toBe('Äpfel rot');
    expect(capitalizeFirst('iPhone-Kabel')).toBe('iPhone-Kabel');
    expect(capitalizeFirst('Milch')).toBe('Milch');
    expect(capitalizeFirst('3 kg mehl')).toBe('3 kg mehl');
  });

  it('gezeigte Teile tauschen ihre Plätze, alle anderen bleiben stehen', () => {
    expect(reorderWithSlots(['A', 'x', 'B', 'y', 'C'], ['C', 'A', 'B'])).toEqual(['C', 'x', 'A', 'y', 'B']);
    expect(reorderWithSlots(['A', 'B'], ['B', 'neu', 'A'])).toEqual(['B', 'A', 'neu']);
  });

  it('neuer Artikel wird beim Anlegen großgeschrieben, bekannter behält seinen Namen', async () => {
    const db = openDb();
    await ensureShoppingDefaults(db, ctx);
    expect((await rememberItem(db, ctx, { name: 'kartoffeln' })).name).toBe('Kartoffeln');
    expect((await rememberItem(db, ctx, { name: 'KARTOFFELN' })).name).toBe('Kartoffeln');
  });

  it('Artikel-Reihenfolge gilt für alle Listen, Kategorien-Reihenfolge ebenso', async () => {
    const db = openDb();
    await ensureShoppingDefaults(db, ctx);
    const list = defaultListId(HOUSEHOLD);
    const other = await createList(db, ctx, 'Drogerie');
    for (const name of ['Brot', 'Milch', 'Seife']) await addToList(db, ctx, list, name);
    await addToList(db, ctx, other.id, 'Milch');
    await addToList(db, ctx, other.id, 'Seife');
    const sonstiges = presetCategoryId(HOUSEHOLD, 'sonstiges');
    // in Liste 1: Seife, Brot, Milch
    await reorderItems(db, HOUSEHOLD, sonstiges, [itemId(HOUSEHOLD, 'seife'), itemId(HOUSEHOLD, 'brot'), itemId(HOUSEHOLD, 'milch')]);

    const views = toEntryViews((await allEntries(db)).filter((e) => e.list_id === other.id), await allItems(db));
    const categories = (await db.rows('categories').toArray()) as CategoryRow[];
    expect(groupOpenEntries(views, categories)[0]!.entries.map((e) => e.name)).toEqual(['Seife', 'Milch']);

    // Kategorien: „Sonstiges“ vor „Obst & Gemüse“ schieben, die übrigen bleiben, wo sie sind
    const obst = presetCategoryId(HOUSEHOLD, 'obst-gemuese');
    await reorderCategories(db, HOUSEHOLD, [sonstiges, obst]);
    const order = (await activeCategories(db, HOUSEHOLD)).map((c) => c.id);
    expect(order[0]).toBe(sonstiges);
    expect(order.at(-1)).toBe(obst);
  });
});

// ------------------------------------------------------------------------------------------------ Kategorien
describe('Kategorien verwalten', () => {
  it('neue Kategorie kommt vor „Sonstiges“; Löschen schiebt nach „Sonstiges“, Rückgängig holt alles zurück', async () => {
    const db = openDb();
    await ensureShoppingDefaults(db, ctx);
    const created = await createCategory(db, ctx, { name: '  Tierbedarf ', icon: 'paw-print' });
    const order = (await activeCategories(db, HOUSEHOLD)).map((c) => c.name);
    expect(order.at(-2)).toBe('Tierbedarf');
    expect(order.at(-1)).toBe('Sonstiges');

    const list = defaultListId(HOUSEHOLD);
    const added = await addToList(db, ctx, list, 'Katzenfutter');
    if (added.status !== 'added') throw new Error('nicht angelegt');
    await updateEntry(db, added.entry.id, { category_id: created.id });

    const deleted = await deleteCategory(db, HOUSEHOLD, created.id);
    const sonstiges = presetCategoryId(HOUSEHOLD, 'sonstiges');
    expect(((await db.rows('items').get(added.item.id)) as ItemRow).category_id).toBe(sonstiges);
    expect(((await db.rows('shopping_list_entries').get(added.entry.id)) as ShoppingEntryRow).category_id).toBe(sonstiges);

    await restoreCategory(db, deleted);
    expect(((await db.rows('items').get(added.item.id)) as ItemRow).category_id).toBe(created.id);
    expect(((await db.rows('shopping_list_entries').get(added.entry.id)) as ShoppingEntryRow).category_id).toBe(created.id);
    await expect(deleteCategory(db, HOUSEHOLD, sonstiges)).rejects.toThrow();
  });
});

// ------------------------------------------------------------------------------------------------ Umbenennen lokal
describe('Umbenennen auf einem Gerät', () => {
  it('nur Groß-/Kleinschreibung: derselbe Artikel, nur der Name ändert sich', async () => {
    const db = openDb();
    await ensureShoppingDefaults(db, ctx);
    const item = await rememberItem(db, ctx, { name: 'iPhone-Kabel' });
    const result = await renameItem(db, ctx, item.id, 'IPhone-Kabel');
    expect(result.status).toBe('renamed');
    expect(await db.rows('items').count()).toBe(1);
    expect(((await db.rows('items').get(item.id)) as ItemRow).name).toBe('IPhone-Kabel');
  });

  it('echter neuer Name: Umzug mit Kategorie, Favorit und Platz; Eintrag zieht mit', async () => {
    const db = openDb();
    await ensureShoppingDefaults(db, ctx);
    const list = defaultListId(HOUSEHOLD);
    const added = await addToList(db, ctx, list, '4 Toilettenpaier');
    if (added.status !== 'added') throw new Error('nicht angelegt');
    const drogerie = presetCategoryId(HOUSEHOLD, 'drogerie');
    await updateEntry(db, added.entry.id, { category_id: drogerie });
    await setItemFavorite(db, added.item.id, true);

    const result = await renameItemEverywhere(db, ctx, added.item.id, 'Toilettenpapier');
    expect(result.status).toBe('moved');
    const target = (await db.rows('items').get(itemId(HOUSEHOLD, 'toilettenpapier'))) as ItemRow;
    expect(target).toMatchObject({ name: 'Toilettenpapier', category_id: drogerie, is_favorite: true, deleted_at: null });
    const old = (await db.rows('items').get(added.item.id)) as ItemRow;
    expect(old.merged_into).toBe(target.id);
    expect(old.deleted_at).not.toBeNull();
    expect(((await db.rows('shopping_list_entries').get(added.entry.id)) as ShoppingEntryRow).item_id).toBe(target.id);
  });

  it('wer den Umzug kennt und später den alten Namen eintippt, bekommt den alten Artikel zurück', async () => {
    const db = openDb();
    await ensureShoppingDefaults(db, ctx);
    const milch = await rememberItem(db, ctx, { name: 'Milch' });
    await renameItem(db, ctx, milch.id, 'Hafermilch');
    const again = await rememberItem(db, ctx, { name: 'milch' });
    expect(again).toMatchObject({ id: milch.id, deleted_at: null, merged_into: null });
    expect(again.merged_at).toBeTruthy();
  });

  it('Umbenennen auf einen Namen, der offen auf derselben Liste steht: Menge und Notiz des anderen bleiben', async () => {
    const db = openDb();
    await ensureShoppingDefaults(db, ctx);
    const list = defaultListId(HOUSEHOLD);
    const milch = await addToList(db, ctx, list, '2 l Milch', at(1));
    const typo = await addToList(db, ctx, list, 'Milsh', at(2));
    if (milch.status !== 'added' || typo.status !== 'added') throw new Error('nicht angelegt');
    await updateEntry(db, milch.entry.id, { note: 'Bio' }, at(3));

    // wie das Bearbeiten-Blatt: Formular schickt Menge/Notiz des bearbeiteten Eintrags (leer) mit
    const result = await saveEntryEdit(
      db,
      ctx,
      { id: typo.entry.id, item_id: typo.item.id, list_id: list, name: 'Milsh', isFavorite: false },
      { patch: { quantity: null, unit: null, note: null }, favorite: true, name: 'Milch' },
      at(4),
    );
    expect(result?.status).toBe('moved');
    const open = (await allEntries(db)).filter((e) => !e.deleted_at && e.list_id === list);
    expect(open).toHaveLength(1);
    expect(open[0]).toMatchObject({ item_id: milch.item.id, quantity: 2, unit: 'l', note: 'Bio' });
    expect(((await db.rows('items').get(milch.item.id)) as ItemRow).is_favorite).toBe(true);
  });

  it('Reparatur ist idempotent', async () => {
    const db = openDb();
    await ensureShoppingDefaults(db, ctx);
    const added = await addToList(db, ctx, defaultListId(HOUSEHOLD), 'Nudln');
    if (added.status !== 'added') throw new Error('nicht angelegt');
    await renameItemEverywhere(db, ctx, added.item.id, 'Nudeln');
    expect(await repairMergedEntries(db, HOUSEHOLD)).toBe(0);
  });
});

// ------------------------------------------------------------------------------------------------ Umbenennen mit Sync
function setup() {
  checkUploadOrder(tables);
  const server = new FakeServer(
    Object.fromEntries(
      tables.map((t) => [t.name, t.name === 'items' ? ['household_id', 'name_key', 'created_by', 'created_at'] : ['household_id', 'created_by', 'created_at']]),
    ),
    Object.fromEntries(tables.map((t) => [t.name, t.references ?? {}])),
    { items: serverItemsMergeGuard },
  );
  const device = () => {
    const db = openDb();
    const engine = createSyncEngine({ db, transport: server.transportFor(USER), tables, getHouseholdIds: () => [HOUSEHOLD] });
    /** wie in der App: abgleichen, danach Einträge reparieren, Reparatur wieder hochladen */
    const sync = async () => {
      expect((await engine.sync()).ok).toBe(true);
      if (await repairMergedEntries(db, HOUSEHOLD)) expect((await engine.sync()).ok).toBe(true);
    };
    return { db, sync };
  };
  /** Prüft den Endstand auf dem Server: keine verwaisten, keine doppelten offenen Einträge */
  const serverState = () => {
    const items = [...server.table('items').values()] as ItemRow[];
    const entries = ([...server.table('shopping_list_entries').values()] as ShoppingEntryRow[]).filter((e) => !e.deleted_at);
    const active = new Set(items.filter((i) => !i.deleted_at).map((i) => i.id));
    const orphans = entries.filter((e) => !active.has(e.item_id));
    const openKeys = entries.filter((e) => !e.checked_at).map((e) => `${e.list_id}|${e.item_id}`);
    const duplicates = openKeys.filter((k, i) => openKeys.indexOf(k) !== i);
    return { items, entries, active, orphans, duplicates };
  };
  return { server, device, serverState };
}

describe('Umbenennen, während ein anderes Gerät offline ist', () => {
  it('Offline-Gerät legt mit altem Namen an und ändert einen Eintrag: nichts geht verloren, nichts doppelt', async () => {
    const { server, device, serverState } = setup();
    const A = device();
    const B = device();
    await ensureShoppingDefaults(A.db, ctx, at(0));
    const list = defaultListId(HOUSEHOLD);
    const first = await addToList(A.db, ctx, list, 'Toilettenpaier', at(1));
    if (first.status !== 'added') throw new Error('nicht angelegt');
    await A.sync();
    await B.sync();

    // B geht offline: ändert den bestehenden Eintrag und setzt den alten Namen auf eine zweite Liste
    server.offline = true;
    const drogerie = await createList(B.db, ctx, 'Drogerie', at(2));
    await updateEntry(B.db, first.entry.id, { quantity: 3, note: 'die weiche' }, at(3));
    const second = await addToList(B.db, ctx, drogerie.id, 'Toilettenpaier', at(4));
    if (second.status !== 'added') throw new Error('nicht angelegt');
    server.offline = false;

    // A benennt um (früher als B's Änderungen, aber B lädt erst danach hoch)
    await renameItemEverywhere(A.db, ctx, first.item.id, 'Toilettenpapier', at(2));
    await A.sync();
    await B.sync();
    await A.sync();

    const state = serverState();
    const target = itemId(HOUSEHOLD, 'toilettenpapier');
    expect(state.orphans).toEqual([]);
    expect(state.duplicates).toEqual([]);
    expect(state.active.has(first.item.id)).toBe(false);
    expect(server.table('items').get(first.item.id)).toMatchObject({ merged_into: target });
    expect(server.table('shopping_list_entries').get(first.entry.id)).toMatchObject({
      item_id: target,
      quantity: 3,
      note: 'die weiche',
    });
    expect(server.table('shopping_list_entries').get(second.entry.id)).toMatchObject({
      item_id: target,
      list_id: drogerie.id,
      deleted_at: null,
    });
    // beide Geräte sehen dasselbe
    for (const d of [A, B]) {
      const items = (await allItems(d.db)).filter((i) => !i.deleted_at).map((i) => i.name);
      expect(items).toContain('Toilettenpapier');
      expect(items).not.toContain('Toilettenpaier');
    }
  });

  it('Offline-Änderung am umgezogenen Eintrag (neuer als der Umzug) wird danach trotzdem richtig umgehängt', async () => {
    const { server, device, serverState } = setup();
    const A = device();
    const B = device();
    await ensureShoppingDefaults(A.db, ctx, at(0));
    const list = defaultListId(HOUSEHOLD);
    const seed = await addToList(A.db, ctx, list, 'Nudln', at(1));
    if (seed.status !== 'added') throw new Error('nicht angelegt');
    await A.sync();
    await B.sync();

    // B offline: tippt den alten Namen mit Menge erneut ein (der offene Eintrag bekommt die Menge)
    server.offline = true;
    const bEntry = await addToList(B.db, ctx, list, '2 Packung Nudln', at(3));
    expect(bEntry.status).toBe('exists'); // war schon offen → nur Menge aktualisiert
    server.offline = false;

    // A korrigiert den Namen; B's Änderung ist neuer und überschreibt beim Hochladen den Verweis wieder
    await renameItemEverywhere(A.db, ctx, seed.item.id, 'Nudeln', at(2));
    await A.sync();
    await B.sync();
    await A.sync();

    const state = serverState();
    expect(state.orphans).toEqual([]);
    expect(state.duplicates).toEqual([]);
    const open = state.entries.filter((e) => e.list_id === list && !e.checked_at);
    expect(open).toHaveLength(1);
    expect(open[0]).toMatchObject({ item_id: itemId(HOUSEHOLD, 'nudeln'), quantity: 2, unit: 'Packung' });
  });

  it('zwei Einträge in derselben Liste (einer offline angelegt) → einer bleibt, Menge und Notiz bleiben erhalten', async () => {
    const { server, device, serverState } = setup();
    const A = device();
    const B = device();
    await ensureShoppingDefaults(A.db, ctx, at(0));
    const list = defaultListId(HOUSEHOLD);
    // „Klopapier“ und „Toilettenpaier“ gibt es beide schon auf der Liste
    const keep = await addToList(A.db, ctx, list, 'Klopapier', at(1));
    const typo = await addToList(A.db, ctx, list, 'Toilettenpaier', at(1));
    if (keep.status !== 'added' || typo.status !== 'added') throw new Error('nicht angelegt');
    await A.sync();
    await B.sync();

    server.offline = true;
    await updateEntry(B.db, typo.entry.id, { quantity: 8, unit: 'Packung', note: 'Vorrat' }, at(3));
    server.offline = false;

    // A benennt „Toilettenpaier“ in den schon vorhandenen „Klopapier“ um
    await renameItemEverywhere(A.db, ctx, typo.item.id, 'Klopapier', at(2));
    await A.sync();
    await B.sync();
    await A.sync();

    const state = serverState();
    expect(state.orphans).toEqual([]);
    expect(state.duplicates).toEqual([]);
    const open = state.entries.filter((e) => e.list_id === list && !e.checked_at);
    expect(open).toHaveLength(1);
    expect(open[0]).toMatchObject({ item_id: keep.item.id, quantity: 8, unit: 'Packung', note: 'Vorrat' });
  });

  it('Kette „Toilettenpaier“ → „Toilettenpapier“ → „Klopapier“, anderes Gerät nutzt offline noch den ersten Namen', async () => {
    const { server, device, serverState } = setup();
    const A = device();
    const B = device();
    await ensureShoppingDefaults(A.db, ctx, at(0));
    const list = defaultListId(HOUSEHOLD);
    const first = await addToList(A.db, ctx, list, 'Toilettenpaier', at(1));
    if (first.status !== 'added') throw new Error('nicht angelegt');
    await A.sync();
    await B.sync();

    server.offline = true;
    const drogerie = await createList(B.db, ctx, 'Drogerie', at(2));
    const offline = await addToList(B.db, ctx, drogerie.id, '6 Toilettenpaier', at(5));
    if (offline.status !== 'added') throw new Error('nicht angelegt');
    await updateEntry(B.db, first.entry.id, { note: 'große Packung' }, at(6));
    server.offline = false;

    await renameItemEverywhere(A.db, ctx, first.item.id, 'Toilettenpapier', at(2));
    await A.sync();
    await renameItemEverywhere(A.db, ctx, itemId(HOUSEHOLD, 'toilettenpapier'), 'Klopapier', at(3));
    await A.sync();
    await B.sync();
    await A.sync();
    await B.sync();

    const klo = itemId(HOUSEHOLD, 'klopapier');
    const state = serverState();
    expect(state.orphans).toEqual([]);
    expect(state.duplicates).toEqual([]);
    expect([...state.active].filter((id) => (server.table('items').get(id) as ItemRow).name.includes('papier'))).toEqual([klo]);
    expect(server.table('shopping_list_entries').get(offline.entry.id)).toMatchObject({ item_id: klo, quantity: 6 });
    expect(server.table('shopping_list_entries').get(first.entry.id)).toMatchObject({ item_id: klo, note: 'große Packung' });
    for (const d of [A, B]) {
      const names = (await allItems(d.db)).filter((i) => !i.deleted_at).map((i) => i.name);
      expect(names).toContain('Klopapier');
      expect(names).not.toContain('Toilettenpaier');
      expect(names).not.toContain('Toilettenpapier');
    }
  });

  it('über Kreuz umbenannt (A: Milch → Hafermilch, B offline: Hafermilch → Milch): ein Artikel bleibt, nichts verwaist', async () => {
    const { server, device, serverState } = setup();
    const A = device();
    const B = device();
    await ensureShoppingDefaults(A.db, ctx, at(0));
    const list = defaultListId(HOUSEHOLD);
    const milch = await addToList(A.db, ctx, list, 'Milch', at(1));
    const hafer = await addToList(A.db, ctx, list, 'Hafermilch', at(1));
    if (milch.status !== 'added' || hafer.status !== 'added') throw new Error('nicht angelegt');
    await A.sync();
    await B.sync();

    server.offline = true;
    await renameItemEverywhere(B.db, ctx, hafer.item.id, 'Milch', at(3));
    server.offline = false;
    await renameItemEverywhere(A.db, ctx, milch.item.id, 'Hafermilch', at(2));
    await A.sync();
    await B.sync();
    await A.sync();
    await B.sync();

    const state = serverState();
    expect(state.orphans).toEqual([]);
    expect(state.duplicates).toEqual([]);
    const both = [milch.item.id, hafer.item.id].filter((id) => state.active.has(id));
    expect(both).toHaveLength(1);
    expect(state.entries.filter((e) => e.list_id === list && !e.checked_at)).toHaveLength(1);
    // beide Geräte sehen denselben aktiven Artikel
    for (const d of [A, B]) {
      const active = (await allItems(d.db)).filter((i) => !i.deleted_at).map((i) => i.id);
      expect(active).toContain(both[0]);
      expect(await repairMergedEntries(d.db, HOUSEHOLD)).toBe(0);
    }
  });

  it('ältere App-Version ohne die neuen Felder holt den umgezogenen Artikel nicht zurück', async () => {
    const { server, device, serverState } = setup();
    const A = device();
    await ensureShoppingDefaults(A.db, ctx, at(0));
    const added = await addToList(A.db, ctx, defaultListId(HOUSEHOLD), 'Brot', at(1));
    if (added.status !== 'added') throw new Error('nicht angelegt');
    await A.sync();
    await renameItemEverywhere(A.db, ctx, added.item.id, 'Vollkornbrot', at(2));
    await A.sync();

    // So lädt eine alte Version hoch: ganze Zeile ohne merged_*, wieder „lebendig“
    const stale = { ...(server.table('items').get(added.item.id) as SyncRow) };
    delete stale.merged_into;
    delete stale.merged_at;
    stale.deleted_at = null;
    stale.updated_at = at(9).toISOString();
    await server.transportFor(USER).upsert('items', [stale]);
    expect(server.table('items').get(added.item.id)).toMatchObject({ merged_into: itemId(HOUSEHOLD, 'vollkornbrot') });
    expect(serverState().active.has(added.item.id)).toBe(false);
  });

  it('bewusstes Wiederbeleben auf einem Gerät, das den Umzug kennt, kommt auf dem Server an', async () => {
    const { server, device } = setup();
    const A = device();
    const B = device();
    await ensureShoppingDefaults(A.db, ctx, at(0));
    const milch = await rememberItem(A.db, ctx, { name: 'Milch' }, at(1));
    await A.sync();
    await renameItem(A.db, ctx, milch.id, 'Hafermilch', at(2));
    await A.sync();
    await B.sync(); // B kennt jetzt den Umzug
    await addToList(B.db, ctx, defaultListId(HOUSEHOLD), 'Milch', at(5));
    await B.sync();
    expect(server.table('items').get(milch.id)).toMatchObject({ deleted_at: null, merged_into: null });
    expect(server.table('items').get(itemId(HOUSEHOLD, 'hafermilch'))).toMatchObject({ deleted_at: null });
  });
});
