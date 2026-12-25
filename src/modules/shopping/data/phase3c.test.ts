import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { defaultListId, itemId, presetCategoryId } from '@/shared/catalog/ids';
import {
  createStore,
  deleteStore,
  findDuplicateName,
  forgetItems,
  knownItems,
  reorderStores,
  restoreItems,
  restoreStore,
  updateItemDefaults,
} from '@/shared/catalog/manage';
import { serverItemsMergeGuard } from '@/shared/catalog/mergeGuard';
import { parseQuickInput } from '@/shared/catalog/quickInput';
import { rememberItem, reorderItems, resolveMergedItem, setItemFavorite } from '@/shared/catalog/repository';
import { favoriteItems, suggestItems } from '@/shared/catalog/suggest';
import { catalogTables, type CategoryRow, type ItemRow, type StoreRow } from '@/shared/catalog/tables';
import { HomebaseDB } from '@/shared/db/database';
import { buildExport, exportFileName } from '@/shared/db/exportData';
import { checkUploadOrder, createSyncEngine } from '@/shared/sync/engine';
import { FakeServer } from '@/shared/sync/testing/fakeServer';
import { entryPatchFromForm } from './entryForm';
import { applyEntryFilter, isFilterActive, toggleSelection } from './filter';
import { groupOpenEntries, toEntryViews } from './grouping';
import { saveItemEdit } from './items';
import { saveEntryEdit } from './merge';
import {
  createPriority,
  deletePriority,
  normalPriorityId,
  presetPriorityId,
  priorityInfo,
  priorityLevel,
  reorderPriorities,
  restorePriority,
  seedPriorityPresets,
  storedPriorityId,
  urgentPriorityId,
} from './priorities';
import { addToList, createList, ensureShoppingDefaults, finishShopping, setChecked, setEntriesPriority, updateEntry } from './repository';
import { shoppingTables, type PriorityRow, type ShoppingEntryRow } from './tables';
import { openEntryCount, tileLists } from './tile';

const USER = '11111111-1111-4111-8111-111111111111';
const HOUSEHOLD = '22222222-2222-4222-8222-222222222222';
const OTHER_HOUSEHOLD = '33333333-3333-4333-8333-333333333333';
const ctx = { userId: USER, householdId: HOUSEHOLD };
const tables = [...catalogTables, ...shoppingTables];

let counter = 0;
const openDbs: HomebaseDB[] = [];
function openDb() {
  const db = new HomebaseDB(`phase3c-test-${++counter}`, tables);
  openDbs.push(db);
  return db;
}
afterEach(async () => {
  for (const db of openDbs.splice(0)) {
    db.close();
    await db.delete();
  }
});

const at = (minute: number) => new Date(Date.UTC(2026, 11, 14, 12, minute));
const LIST = defaultListId(HOUSEHOLD);
const DRINGEND = presetPriorityId(HOUSEHOLD, 'dringend');
const OPTIONAL = presetPriorityId(HOUSEHOLD, 'optional');
const NORMAL = normalPriorityId(HOUSEHOLD);

async function priorities(db: HomebaseDB) {
  return (await db.rows('shopping_priorities').toArray()) as PriorityRow[];
}
async function stores(db: HomebaseDB) {
  return (await db.rows('stores').toArray()) as StoreRow[];
}
async function entries(db: HomebaseDB) {
  return (await db.rows('shopping_list_entries').toArray()) as ShoppingEntryRow[];
}
async function views(db: HomebaseDB) {
  return toEntryViews(
    (await entries(db)).filter((e) => e.list_id === LIST),
    (await db.rows('items').toArray()) as ItemRow[],
    { priorities: priorityInfo(await priorities(db), HOUSEHOLD), stores: await stores(db) },
  );
}
async function added(db: HomebaseDB, text: string, now?: Date) {
  const result = await addToList(db, ctx, LIST, text, now);
  if (result.status === 'empty') throw new Error('leer');
  return result;
}

// ------------------------------------------------------------------------------------------------ Prioritäten
describe('Prioritäten', () => {
  it('Vorlagen Dringend/Normal/Optional genau einmal, mit festen IDs (zwei Geräte → gleiche Zeilen)', async () => {
    const a = openDb();
    const b = openDb();
    await ensureShoppingDefaults(a, ctx, at(0));
    await ensureShoppingDefaults(a, ctx, at(1));
    await seedPriorityPresets(b, ctx, at(5));
    const rowsA = await priorities(a);
    const rowsB = await priorities(b);
    expect(rowsA.map((p) => p.name).sort()).toEqual(['Dringend', 'Normal', 'Optional']);
    expect(rowsA.map((p) => p.id).sort()).toEqual([DRINGEND, NORMAL, OPTIONAL].sort());
    expect(rowsB.map((p) => [p.id, p.updated_at, p.sort_order]).sort()).toEqual(
      rowsA.map((p) => [p.id, p.updated_at, p.sort_order]).sort(),
    );
    // andere Haushalte bekommen andere IDs
    expect(presetPriorityId(OTHER_HOUSEHOLD, 'dringend')).not.toBe(DRINGEND);
  });

  it('Stufe: vor „Normal“ = wichtig, danach = weniger wichtig; Reihenfolge ändern ändert die Stufe', async () => {
    const db = openDb();
    await ensureShoppingDefaults(db, ctx);
    let info = priorityInfo(await priorities(db), HOUSEHOLD);
    expect(priorityLevel(DRINGEND, info)).toBe('high');
    expect(priorityLevel(NORMAL, info)).toBe('normal');
    expect(priorityLevel(OPTIONAL, info)).toBe('low');
    const bald = await createPriority(db, ctx, { name: 'bald', color: 'orange', icon: 'clock' });
    expect(bald.name).toBe('Bald');
    info = priorityInfo(await priorities(db), HOUSEHOLD);
    expect(info.list.map((p) => p.name)).toEqual(['Dringend', 'Normal', 'Optional', 'Bald']);
    expect(priorityLevel(bald.id, info)).toBe('low');
    await reorderPriorities(db, HOUSEHOLD, [bald.id, DRINGEND, NORMAL, OPTIONAL]);
    info = priorityInfo(await priorities(db), HOUSEHOLD);
    expect(priorityLevel(bald.id, info)).toBe('high');
  });

  it('„!Milch“ setzt Dringend, auch beim schon offenen Eintrag; ohne „!“ bleibt es Normal (leer)', async () => {
    const db = openDb();
    await ensureShoppingDefaults(db, ctx);
    expect(parseQuickInput('!Milch')).toEqual({ name: 'Milch', quantity: null, unit: null, urgent: true });
    expect(parseQuickInput('!! 2 l Milch')).toEqual({ name: 'Milch', quantity: 2, unit: 'l', urgent: true });
    expect(parseQuickInput('Milch')).toEqual({ name: 'Milch', quantity: null, unit: null });

    const brot = await added(db, 'Brot');
    expect(brot.entry.priority_id).toBeNull();
    const milch = await added(db, '!Milch');
    expect(milch.entry.priority_id).toBe(DRINGEND);
    expect(milch.item.name).toBe('Milch');
    const again = await added(db, '!brot');
    expect(again).toMatchObject({ status: 'exists', updated: true });
    expect(again.entry.priority_id).toBe(DRINGEND);
    expect((await views(db)).find((v) => v.name === 'Milch')).toMatchObject({ level: 'high', priority: { name: 'Dringend' } });
  });

  it('„!“ ohne die Vorlage Dringend: erste wichtigere Priorität, sonst bleibt es Normal', async () => {
    const db = openDb();
    await ensureShoppingDefaults(db, ctx);
    await deletePriority(db, HOUSEHOLD, DRINGEND);
    expect(urgentPriorityId(priorityInfo(await priorities(db), HOUSEHOLD), HOUSEHOLD)).toBeNull();
    expect((await added(db, '!Eier')).entry.priority_id).toBeNull();

    const sofort = await createPriority(db, ctx, { name: 'Sofort', color: 'rot', icon: null });
    await reorderPriorities(db, HOUSEHOLD, [sofort.id, NORMAL, OPTIONAL]);
    expect((await added(db, '!Butter')).entry.priority_id).toBe(sofort.id);
  });

  it('gelöschte Priorität: Einträge gelten als Normal, ohne umgeschrieben zu werden; Rückgängig stellt alles her', async () => {
    const db = openDb();
    await ensureShoppingDefaults(db, ctx);
    const milch = await added(db, 'Milch');
    await updateEntry(db, milch.entry.id, { priority_id: OPTIONAL });
    await deletePriority(db, HOUSEHOLD, OPTIONAL);
    const stored = (await db.rows('shopping_list_entries').get(milch.entry.id)) as ShoppingEntryRow;
    expect(stored.priority_id).toBe(OPTIONAL); // nichts umgeschrieben
    expect((await views(db))[0]).toMatchObject({ level: 'normal', priority: { id: NORMAL } });
    await restorePriority(db, OPTIONAL);
    expect((await views(db))[0]).toMatchObject({ level: 'low', priority: { id: OPTIONAL } });
    await expect(deletePriority(db, HOUSEHOLD, NORMAL)).rejects.toThrow();
  });

  it('„Normal“ wird als leer gespeichert (Formular und Auswahl)', async () => {
    expect(storedPriorityId(NORMAL, HOUSEHOLD)).toBeNull();
    expect(storedPriorityId(DRINGEND, HOUSEHOLD)).toBe(DRINGEND);
    const base = { quantity: '', unit: '', note: '', categoryId: '', initialCategoryId: '', normalPriorityId: NORMAL };
    expect(entryPatchFromForm({ ...base, priorityId: NORMAL, initialPriorityId: DRINGEND })).toMatchObject({ priority_id: null });
    expect(entryPatchFromForm({ ...base, priorityId: DRINGEND, initialPriorityId: NORMAL })).toMatchObject({ priority_id: DRINGEND });
    expect(entryPatchFromForm({ ...base, priorityId: NORMAL, initialPriorityId: NORMAL })).not.toHaveProperty('priority_id');

    const db = openDb();
    await ensureShoppingDefaults(db, ctx);
    const a = await added(db, 'Äpfel');
    const b = await added(db, '!Birnen');
    const before = await setEntriesPriority(db, [a.entry.id, b.entry.id], OPTIONAL);
    expect(before).toEqual([
      { id: a.entry.id, priority_id: null },
      { id: b.entry.id, priority_id: DRINGEND },
    ]);
  });
});

// ------------------------------------------------------------------------------------------------ Geschäfte
describe('Geschäfte', () => {
  it('Eintrag bekommt ein Geschäft, der Artikel merkt es sich; gelöschtes Geschäft zählt als „ohne“', async () => {
    const db = openDb();
    await ensureShoppingDefaults(db, ctx);
    const dm = await createStore(db, ctx, ' dm ');
    const markt = await createStore(db, ctx, 'Wochenmarkt');
    expect([dm.name, markt.name]).toEqual(['dm', 'Wochenmarkt']); // so, wie getippt (nur Leerzeichen weg)
    const seife = await added(db, 'Seife');
    await updateEntry(db, seife.entry.id, { store_id: dm.id });
    expect(((await db.rows('items').get(seife.item.id)) as ItemRow).default_store_id).toBe(dm.id);

    // nächster Einkauf: Seife landet gleich beim Geschäft
    await setChecked(db, seife.entry.id, true, USER);
    await finishShopping(db, LIST);
    const next = await added(db, 'Seife');
    expect(next.status).toBe('added');
    expect(next.entry.store_id).toBe(dm.id);

    // Geschäft gelöscht: Anzeige „ohne“, neue Einträge ohne Geschäft, Rückgängig holt die Zuordnung zurück
    await deleteStore(db, dm.id);
    expect((await views(db)).find((v) => v.id === next.entry.id)?.store).toBeNull();
    await setChecked(db, next.entry.id, true, USER);
    await finishShopping(db, LIST);
    expect((await added(db, 'Seife')).entry.store_id).toBeNull();
    await restoreStore(db, dm.id);
    expect((await views(db)).find((v) => v.name === 'Seife')?.store).toBeNull(); // dieser Eintrag ohne
    expect(((await db.rows('items').get(seife.item.id)) as ItemRow).default_store_id).toBe(dm.id);

    await reorderStores(db, HOUSEHOLD, [markt.id, dm.id]);
    expect((await stores(db)).sort((a, b) => a.sort_order - b.sort_order).map((s) => s.name)).toEqual(['Wochenmarkt', 'dm']);
  });

  it('doppelte Namen werden erkannt (groß/klein und Leerzeichen egal, gelöschte und der eigene zählen nicht)', () => {
    const rows = [
      { id: '1', name: 'Getränke', deleted_at: null },
      { id: '2', name: 'Alt', deleted_at: '2026-01-01T00:00:00Z' },
    ];
    expect(findDuplicateName(rows, '  getränke ')?.id).toBe('1');
    expect(findDuplicateName(rows, 'Getränke', '1')).toBeUndefined();
    expect(findDuplicateName(rows, 'alt')).toBeUndefined();
  });

  it('Standardmenge des Artikels gilt, wenn keine Menge getippt wurde', async () => {
    const db = openDb();
    await ensureShoppingDefaults(db, ctx);
    const item = await rememberItem(db, ctx, { name: 'Eier' });
    await updateItemDefaults(db, item.id, { default_quantity: 10, default_unit: null });
    expect((await added(db, 'Eier')).entry).toMatchObject({ quantity: 10, unit: null });
    const wasser = await rememberItem(db, ctx, { name: 'Wasser' });
    await updateItemDefaults(db, wasser.id, { default_quantity: 6, default_unit: 'Fl.' });
    expect((await added(db, '2 Wasser')).entry).toMatchObject({ quantity: 2, unit: null });
  });
});

// ------------------------------------------------------------------------------------------------ Filter
describe('Filter', () => {
  it('Priorität UND Geschäft; Einträge ohne Geschäft bleiben sichtbar; Unbekanntes zählt als „alle“', async () => {
    const db = openDb();
    await ensureShoppingDefaults(db, ctx);
    const dm = await createStore(db, ctx, 'dm');
    const aldi = await createStore(db, ctx, 'Aldi');
    const seife = await added(db, '!Seife');
    await updateEntry(db, seife.entry.id, { store_id: dm.id });
    const milch = await added(db, 'Milch');
    await updateEntry(db, milch.entry.id, { store_id: aldi.id });
    await added(db, '!Brot'); // ohne Geschäft
    const list = await views(db);
    const info = priorityInfo(await priorities(db), HOUSEHOLD);
    const storeIds = new Set([dm.id, aldi.id]);
    const names = (f: Parameters<typeof applyEntryFilter>[1], usePriority = true) =>
      applyEntryFilter(list, f, { priorities: info, storeIds, usePriority }).visible.map((v) => v.name).sort();

    expect(names({ priorities: [DRINGEND], stores: null })).toEqual(['Brot', 'Seife']);
    expect(names({ priorities: [DRINGEND, NORMAL], stores: [aldi.id] })).toEqual(['Brot', 'Milch']);
    expect(names({ priorities: null, stores: [dm.id] })).toEqual(['Brot', 'Seife']);
    expect(names({ priorities: [DRINGEND], stores: null }, false)).toEqual(['Brot', 'Milch', 'Seife']);
    expect(names({ priorities: ['gibt-es-nicht'], stores: ['auch-nicht'] })).toEqual(['Brot', 'Milch', 'Seife']);
    expect(applyEntryFilter(list, { priorities: [NORMAL], stores: null }, { priorities: info, storeIds, usePriority: true }).hidden).toBe(2);
    expect(isFilterActive({ priorities: ['weg'], stores: null }, { priorityIds: new Set(info.byId.keys()), storeIds, usePriority: true })).toBe(false);

    expect(toggleSelection(null, 'a')).toEqual(['a']);
    expect(toggleSelection(['a', 'b'], 'a')).toEqual(['b']);
    expect(toggleSelection(['a'], 'a')).toBeNull();
  });
});

// ------------------------------------------------------------------------------------------------ Artikel verwalten
describe('Bekannte Artikel verwalten', () => {
  it('Vergessen: weg aus Vorschlägen/Favoriten, Einträge bleiben; Rückgängig; neu eintippen holt ihn zurück', async () => {
    const db = openDb();
    await ensureShoppingDefaults(db, ctx);
    const tofu = await added(db, 'Tofu');
    await setItemFavorite(db, tofu.item.id, true);
    const forgotten = await forgetItems(db, [tofu.item.id]);
    let items = (await db.rows('items').toArray()) as ItemRow[];
    expect(knownItems(items)).toHaveLength(0);
    expect(suggestItems(items, 'tof')).toHaveLength(0);
    expect(favoriteItems(items)).toHaveLength(0);
    expect((await views(db)).map((v) => v.name)).toEqual(['Tofu']); // Eintrag bleibt mit Namen

    await restoreItems(db, forgotten);
    items = (await db.rows('items').toArray()) as ItemRow[];
    expect(favoriteItems(items).map((i) => i.name)).toEqual(['Tofu']);

    await forgetItems(db, [tofu.item.id]);
    await setChecked(db, tofu.entry.id, true, USER);
    await finishShopping(db, LIST);
    const back = await added(db, 'tofu');
    expect(back.item).toMatchObject({ id: tofu.item.id, deleted_at: null, is_favorite: false });
  });
});

describe('Artikel bearbeiten (Verwaltung)', () => {
  it('Kategorie und Geschäft ändern: offene Einträge mit dem bisherigen Wert ziehen mit, bewusst andere bleiben', async () => {
    const db = openDb();
    await ensureShoppingDefaults(db, ctx);
    const other = await createList(db, ctx, 'Zweite');
    const dm = await createStore(db, ctx, 'dm');
    const milch = presetCategoryId(HOUSEHOLD, 'milch');
    const sonstiges = presetCategoryId(HOUSEHOLD, 'sonstiges');
    const a = await added(db, 'Hafermilch'); // Kategorie Sonstiges (wie der Artikel)
    const b = await addToList(db, ctx, other.id, 'Hafermilch');
    if (b.status !== 'added') throw new Error('nicht angelegt');
    await db.rows('shopping_list_entries').update(b.entry.id, { category_id: presetCategoryId(HOUSEHOLD, 'getraenke') });

    const result = await saveItemEdit(db, ctx, a.item.id, {
      name: 'Hafermilch',
      defaults: { category_id: milch, default_store_id: dm.id, is_favorite: true, default_quantity: 2, default_unit: 'l' },
    });
    expect(result).toBeNull();
    expect((await db.rows('items').get(a.item.id)) as ItemRow).toMatchObject({
      category_id: milch,
      default_store_id: dm.id,
      is_favorite: true,
      default_quantity: 2,
      default_unit: 'l',
    });
    const after = new Map((await entries(db)).map((e) => [e.id, e]));
    expect(after.get(a.entry.id)).toMatchObject({ category_id: milch, store_id: dm.id });
    expect(after.get(b.entry.id)).toMatchObject({ category_id: presetCategoryId(HOUSEHOLD, 'getraenke'), store_id: dm.id });
    expect(sonstiges).not.toBe(milch);
  });

  it('Umbenennen in der Verwaltung zieht um und übernimmt die Einstellungen auf den neuen Artikel', async () => {
    const db = openDb();
    await ensureShoppingDefaults(db, ctx);
    const typo = await added(db, 'Spagetti');
    const result = await saveItemEdit(db, ctx, typo.item.id, { name: 'Spaghetti', defaults: { is_favorite: true } });
    expect(result?.status).toBe('moved');
    const target = (await db.rows('items').get(itemId(HOUSEHOLD, 'spaghetti'))) as ItemRow;
    expect(target.is_favorite).toBe(true);
    expect((await entries(db)).filter((e) => !e.deleted_at).map((e) => e.item_id)).toEqual([target.id]);
  });
});

// ------------------------------------------------------------------------------------------------ Hinweise aus 3b
describe('Offene Punkte aus der 3b-Prüfung', () => {
  it('fehlendes Glied einer Umzugskette: Eintrag rückt bis zum letzten bekannten Artikel vor', () => {
    const item = (id: string, merged_into: string | null) => ({ id, merged_into }) as ItemRow;
    const byId = new Map([
      ['a', item('a', 'b')],
      ['b', item('b', 'c')], // c ist noch nicht angekommen
    ]);
    expect(resolveMergedItem('a', byId)).toBe('b');
    expect(resolveMergedItem('b', byId)).toBe('b');
  });

  it('Sortieren, wenn die Kategorie des Eintrags von der des Artikels abweicht: landet, wo man ihn hinzieht', async () => {
    const db = openDb();
    await ensureShoppingDefaults(db, ctx);
    const milchprodukte = presetCategoryId(HOUSEHOLD, 'milch');
    const sonstiges = presetCategoryId(HOUSEHOLD, 'sonstiges');
    for (const name of ['Butter', 'Käse']) {
      const r = await added(db, name);
      await updateEntry(db, r.entry.id, { category_id: milchprodukte });
    }
    // Eintrag in „Milchprodukte“, Artikel selbst (noch) in „Sonstiges“
    const quark = await added(db, 'Quark');
    await db.rows('shopping_list_entries').update(quark.entry.id, { category_id: milchprodukte });
    await reorderItems(db, HOUSEHOLD, milchprodukte, [itemId(HOUSEHOLD, 'butter'), quark.item.id, itemId(HOUSEHOLD, 'käse')]);
    const categories = (await db.rows('categories').toArray()) as CategoryRow[];
    const group = groupOpenEntries(await views(db), categories).find((g) => g.key === milchprodukte)!;
    expect(group.entries.map((e) => e.name)).toEqual(['Butter', 'Quark', 'Käse']);
    expect(((await db.rows('items').get(quark.item.id)) as ItemRow).category_id).toBe(sonstiges);
  });

  it('Umbenennen nimmt das gemerkte Geschäft mit; Zusammenlegen behält die Priorität', async () => {
    const db = openDb();
    await ensureShoppingDefaults(db, ctx);
    const dm = await createStore(db, ctx, 'dm');
    const typo = await added(db, '!Zahnpsta');
    await saveEntryEdit(
      db,
      ctx,
      { id: typo.entry.id, item_id: typo.item.id, list_id: LIST, name: 'Zahnpsta', isFavorite: false },
      { patch: { quantity: null, unit: null, note: null, store_id: dm.id }, favorite: false, name: 'Zahnpasta' },
    );
    const item = (await db.rows('items').get(itemId(HOUSEHOLD, 'zahnpasta'))) as ItemRow;
    expect(item.default_store_id).toBe(dm.id);
    const open = (await entries(db)).filter((e) => !e.deleted_at);
    expect(open).toHaveLength(1);
    expect(open[0]).toMatchObject({ item_id: item.id, store_id: dm.id, priority_id: DRINGEND });
  });
});

// ------------------------------------------------------------------------------------------------ Startseite
describe('Kachel „Einkauf“', () => {
  it('zeigt Listen in App-Reihenfolge, roten Punkt nur bei offenen dringenden Einträgen, höchstens 5', async () => {
    const db = openDb();
    await ensureShoppingDefaults(db, ctx);
    const other = await createList(db, ctx, 'Drogerie');
    await added(db, '!Milch');
    const seife = await addToList(db, ctx, other.id, '!Seife');
    if (seife.status !== 'added') throw new Error('nicht angelegt');
    await setChecked(db, seife.entry.id, true, USER); // abgehakt zählt nicht
    const info = priorityInfo(await priorities(db), HOUSEHOLD);
    const lists = [
      { id: LIST, name: 'Einkaufsliste', deleted_at: null },
      { id: other.id, name: 'Drogerie', deleted_at: null },
      { id: 'weg', name: 'Gelöscht', deleted_at: '2026-01-01T00:00:00Z' },
    ];
    expect(tileLists(lists, await entries(db), info)).toEqual([
      { id: LIST, name: 'Einkaufsliste', urgent: true },
      { id: other.id, name: 'Drogerie', urgent: false },
    ]);
  });
  it('Zahl am Symbol: offene Einträge aller Listen, ohne Erledigtes, Gelöschtes und gelöschte Listen', () => {
    const lists = [{ id: 'a' }, { id: 'b' }, { id: 'weg', deleted_at: '2026-12-14' }];
    const entry = (list_id: string, change = {}) => ({ list_id, checked_at: null, deleted_at: null, ...change });
    const entries = [entry('a'), entry('b'), entry('a', { checked_at: '2026-12-14' }), entry('a', { deleted_at: '2026-12-14' }), entry('weg')];
    expect(openEntryCount(lists, entries)).toBe(2);
    expect(openEntryCount([], entries)).toBe(0);
  });
});

// ------------------------------------------------------------------------------------------------ Export
describe('JSON-Export', () => {
  it('nur aktiver Haushalt, keine gelöschten Zeilen, Dateiname mit Datum', async () => {
    const db = openDb();
    await ensureShoppingDefaults(db, ctx);
    await ensureShoppingDefaults(db, { userId: USER, householdId: OTHER_HOUSEHOLD });
    const brot = await added(db, 'Brot');
    const weg = await added(db, 'Weg');
    await db.rows('shopping_list_entries').update(weg.entry.id, { deleted_at: '2026-12-14T00:00:00Z' });

    const file = await buildExport(db, tables, HOUSEHOLD, USER, at(0));
    expect(file).toMatchObject({ format: 'homebase-export', version: 1, household_id: HOUSEHOLD });
    expect(Object.keys(file.tables)).toEqual(tables.map((t) => t.name));
    expect(file.tables.shopping_list_entries!.map((e) => e.id)).toEqual([brot.entry.id]);
    expect(file.tables.shopping_priorities).toHaveLength(3);
    for (const rows of Object.values(file.tables)) {
      for (const row of rows) expect(row.household_id).toBe(HOUSEHOLD);
    }
    expect(exportFileName(new Date(2026, 0, 5, 23, 59))).toBe('homebase-export-2026-01-05.json');
  });
});

// ------------------------------------------------------------------------------------------------ zwei Geräte
function setup() {
  checkUploadOrder(tables);
  const server = new FakeServer(
    Object.fromEntries(
      tables.map((t) => [
        t.name,
        t.name === 'items' ? ['household_id', 'name_key', 'created_by', 'created_at'] : ['household_id', 'created_by', 'created_at'],
      ]),
    ),
    Object.fromEntries(tables.map((t) => [t.name, t.references ?? {}])),
    { items: serverItemsMergeGuard },
  );
  const device = () => {
    const db = openDb();
    const engine = createSyncEngine({ db, transport: server.transportFor(USER), tables, getHouseholdIds: () => [HOUSEHOLD] });
    const sync = async () => expect((await engine.sync()).ok).toBe(true);
    return { db, sync };
  };
  return { server, device };
}

describe('Zwei Geräte', () => {
  it('Prioritäten-Tabelle wird vor den Einträgen hochgeladen (Upload-Reihenfolge)', () => {
    const names = tables.map((t) => t.name);
    expect(names.indexOf('shopping_priorities')).toBeLessThan(names.indexOf('shopping_list_entries'));
    expect(names.indexOf('stores')).toBeLessThan(names.indexOf('items'));
    expect(() => checkUploadOrder(tables)).not.toThrow();
  });

  it('A löscht „Optional“, B weist es offline zu: nach dem Abgleich gilt Normal, nichts verwaist, Server nimmt alles an', async () => {
    const { server, device } = setup();
    const A = device();
    const B = device();
    await ensureShoppingDefaults(A.db, ctx, at(0));
    const milch = await addToList(A.db, ctx, LIST, 'Milch', at(1));
    if (milch.status !== 'added') throw new Error('nicht angelegt');
    await A.sync();
    await B.sync();
    // B hat keine eigenen Vorlagen angelegt, sondern die vom Server übernommen
    expect((await priorities(B.db)).map((p) => p.id).sort()).toEqual([DRINGEND, NORMAL, OPTIONAL].sort());

    server.offline = true;
    await updateEntry(B.db, milch.entry.id, { priority_id: OPTIONAL }, at(3));
    server.offline = false;
    await deletePriority(A.db, HOUSEHOLD, OPTIONAL, at(2));
    await A.sync();
    await B.sync();
    await A.sync();

    const onServer = server.table('shopping_list_entries').get(milch.entry.id) as ShoppingEntryRow;
    expect(onServer.priority_id).toBe(OPTIONAL);
    for (const db of [A.db, B.db]) {
      expect((await views(db))[0]).toMatchObject({ level: 'normal', priority: { id: NORMAL } });
    }
  });

  it('gelöschtes Geschäft: ein Offline-Gerät weist es noch zu → Eintrag gilt überall als „ohne Geschäft“', async () => {
    const { server, device } = setup();
    const A = device();
    const B = device();
    await ensureShoppingDefaults(A.db, ctx, at(0));
    const dm = await createStore(A.db, ctx, 'dm', at(1));
    const seife = await addToList(A.db, ctx, LIST, 'Seife', at(2));
    if (seife.status !== 'added') throw new Error('nicht angelegt');
    await A.sync();
    await B.sync();

    server.offline = true;
    await updateEntry(B.db, seife.entry.id, { store_id: dm.id }, at(4));
    server.offline = false;
    await deleteStore(A.db, dm.id, at(3));
    await A.sync();
    await B.sync();
    await A.sync();

    expect((server.table('shopping_list_entries').get(seife.entry.id) as ShoppingEntryRow).store_id).toBe(dm.id);
    for (const db of [A.db, B.db]) {
      expect((await views(db))[0]!.store).toBeNull();
      expect(((await db.rows('stores').get(dm.id)) as StoreRow).deleted_at).not.toBeNull();
    }
  });
});
