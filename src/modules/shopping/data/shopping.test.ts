import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { defaultListId, presetCategoryId } from '@/shared/catalog/ids';
import { catalogTables, type CategoryRow, type ItemRow } from '@/shared/catalog/tables';
import { HomebaseDB } from '@/shared/db/database';
import { checkUploadOrder, createSyncEngine } from '@/shared/sync/engine';
import { FakeServer } from '@/shared/sync/testing/fakeServer';
import { entryPatchFromForm } from './entryForm';
import { checkedEntries, groupOpenEntries, toEntryViews } from './grouping';
import {
  addToList,
  createList,
  ensureShoppingDefaults,
  finishShopping,
  restoreEntries,
  setChecked,
  updateEntry,
} from './repository';
import { shoppingTables, type ShoppingEntryRow } from './tables';

const USER = '11111111-1111-4111-8111-111111111111';
const HOUSEHOLD = '22222222-2222-4222-8222-222222222222';
const ctx = { userId: USER, householdId: HOUSEHOLD };
const tables = [...catalogTables, ...shoppingTables];

let counter = 0;
const openDbs: HomebaseDB[] = [];
function openDb() {
  const db = new HomebaseDB(`shopping-test-${++counter}`, tables);
  openDbs.push(db);
  return db;
}
afterEach(async () => {
  for (const db of openDbs.splice(0)) {
    db.close();
    await db.delete();
  }
});

async function entriesOf(db: HomebaseDB, listId: string) {
  return (await db.rows('shopping_list_entries').where('list_id').equals(listId).toArray()) as ShoppingEntryRow[];
}

describe('Einkauf: Daten', () => {
  it('erster Besuch: Kategorien und „Einkaufsliste“ genau einmal', async () => {
    const db = openDb();
    await ensureShoppingDefaults(db, ctx);
    await ensureShoppingDefaults(db, ctx);
    const lists = await db.rows('shopping_lists').toArray();
    expect(lists.map((l) => [l.id, l.name])).toEqual([[defaultListId(HOUSEHOLD), 'Einkaufsliste']]);
    expect(await db.rows('categories').count()).toBeGreaterThan(5);
  });

  it('Schnelleingabe legt Artikel und Eintrag an; doppelt offen gibt es nicht', async () => {
    const db = openDb();
    await ensureShoppingDefaults(db, ctx);
    const listId = defaultListId(HOUSEHOLD);

    const first = await addToList(db, ctx, listId, '2 kg Äpfel');
    expect(first.status).toBe('added');
    if (first.status !== 'added') return;
    expect(first.entry).toMatchObject({ quantity: 2, unit: 'kg', checked_at: null });
    expect(first.item.name).toBe('Äpfel');

    const again = await addToList(db, ctx, listId, 'äpfel');
    expect(again).toMatchObject({ status: 'exists', updated: false });
    expect(await entriesOf(db, listId)).toHaveLength(1);

    // Neue Menge für den offenen Eintrag → Menge wird ersetzt, kein zweiter Eintrag
    const more = await addToList(db, ctx, listId, '3 kg Äpfel');
    expect(more).toMatchObject({ status: 'exists', updated: true, entry: { quantity: 3, unit: 'kg' } });
    expect(await entriesOf(db, listId)).toHaveLength(1);

    // Abgehakt → neuer Eintrag erlaubt (nächster Einkauf)
    await setChecked(db, first.entry.id, true, USER);
    expect((await addToList(db, ctx, listId, 'Äpfel')).status).toBe('added');
    expect(await addToList(db, ctx, listId, '   ')).toEqual({ status: 'empty' });
  });

  it('neue Kategorie am Eintrag merkt sich der Artikel', async () => {
    const db = openDb();
    await ensureShoppingDefaults(db, ctx);
    const listId = defaultListId(HOUSEHOLD);
    const added = await addToList(db, ctx, listId, 'Joghurt');
    if (added.status !== 'added') throw new Error('nicht hinzugefügt');
    const milk = presetCategoryId(HOUSEHOLD, 'milch');
    await updateEntry(db, added.entry.id, { category_id: milk, quantity: 4 });
    expect(((await db.rows('items').get(added.item.id)) as ItemRow).category_id).toBe(milk);

    // Beim nächsten Mal landet Joghurt gleich in „Milch, Käse & Eier“
    const list2 = await createList(db, ctx, '  Wochenende  ');
    expect(list2.name).toBe('Wochenende');
    const next = await addToList(db, ctx, list2.id, 'joghurt');
    expect(next.status === 'added' && next.entry.category_id).toBe(milk);
  });

  it('Einkauf abschließen nimmt nur Abgehaktes von der Liste, Rückgängig holt es zurück', async () => {
    const db = openDb();
    await ensureShoppingDefaults(db, ctx);
    const listId = defaultListId(HOUSEHOLD);
    const a = await addToList(db, ctx, listId, 'Brot');
    await addToList(db, ctx, listId, 'Butter');
    if (a.status !== 'added') throw new Error('nicht hinzugefügt');
    await setChecked(db, a.entry.id, true, USER);

    const removed = await finishShopping(db, listId);
    expect(removed).toEqual([a.entry.id]);
    let open = (await entriesOf(db, listId)).filter((e) => !e.deleted_at);
    expect(open.map((e) => e.checked_at)).toEqual([null]);

    await restoreEntries(db, removed);
    open = (await entriesOf(db, listId)).filter((e) => !e.deleted_at);
    expect(open).toHaveLength(2);
  });

  it('Gruppen in Supermarkt-Reihenfolge, Abgehaktes getrennt, ohne Kategorie ans Ende', () => {
    const cat = (id: string, name: string, sort: number, deleted = false) =>
      ({ id, name, sort_order: sort, deleted_at: deleted ? 'x' : null }) as CategoryRow;
    const categories = [cat('c2', 'Milch', 20, false), cat('c1', 'Obst', 10), cat('c3', 'Alt', 5, true)];
    const items = ['Banane', 'Apfel', 'Käse', 'Seife', 'Quark'].map((n) => ({ id: n, name: n }) as ItemRow);
    const e = (item: string, category: string | null, checked: string | null = null) =>
      ({ id: item, item_id: item, category_id: category, checked_at: checked, deleted_at: null }) as ShoppingEntryRow;
    const views = toEntryViews(
      [e('Käse', 'c2'), e('Banane', 'c1'), e('Apfel', 'c1'), e('Seife', 'c3'), e('Quark', 'c2', '2026-01-01T10:00:00Z')],
      items,
    );
    const groups = groupOpenEntries(views, categories);
    expect(groups.map((g) => [g.category?.name ?? null, g.entries.map((x) => x.name)])).toEqual([
      ['Obst', ['Apfel', 'Banane']],
      ['Milch', ['Käse']],
      [null, ['Seife']],
    ]);
    expect(checkedEntries(views).map((x) => x.name)).toEqual(['Quark']);
  });

  it('offline: neue Liste, neuer Artikel, Eintrag → kommt vollständig auf dem Server an', async () => {
    checkUploadOrder(tables);
    const server = new FakeServer(
      Object.fromEntries(tables.map((t) => [t.name, ['household_id', 'created_by', 'created_at']])),
      Object.fromEntries(tables.map((t) => [t.name, t.references ?? {}])),
    );
    const db = openDb();
    const engine = createSyncEngine({ db, transport: server.transportFor(USER), tables, getHouseholdIds: () => [HOUSEHOLD] });
    server.offline = true;
    await ensureShoppingDefaults(db, ctx);
    const list = await createList(db, ctx, 'Drogerie');
    const added = await addToList(db, ctx, list.id, '2 Zahnpasta');
    expect((await engine.sync()).errorKind).toBe('offline');

    server.offline = false;
    expect((await engine.sync()).ok).toBe(true);
    if (added.status !== 'added') throw new Error('nicht hinzugefügt');
    expect(server.table('shopping_list_entries').get(added.entry.id)).toMatchObject({ list_id: list.id, quantity: 2 });
    expect(await db._outbox.count()).toBe(0);
  });
});

describe('Einkauf: Bearbeiten-Formular', () => {
  const base = { quantity: '2', unit: 'kg', note: '', categoryId: '', initialCategoryId: '' };

  it('neu gewählte Kategorie wird mitgeschickt', () => {
    const patch = entryPatchFromForm({ ...base, initialCategoryId: 'sonstiges-id', categoryId: 'obst-id' });
    expect(patch).toEqual({ quantity: 2, unit: 'kg', note: null, category_id: 'obst-id' });
  });

  it('„Ohne Kategorie“ gewählt → category_id null', () => {
    expect(entryPatchFromForm({ ...base, initialCategoryId: 'x', categoryId: '' })?.category_id).toBeNull();
  });

  it('Kategorie unverändert → nicht mitgeschickt (gelöschte Kategorie bleibt erhalten)', () => {
    expect(entryPatchFromForm({ ...base, initialCategoryId: 'x', categoryId: 'x' })).not.toHaveProperty('category_id');
  });

  it('ungültige Menge → null; Komma-Zahl wird verstanden', () => {
    expect(entryPatchFromForm({ ...base, quantity: 'abc' })).toBeNull();
    expect(entryPatchFromForm({ ...base, quantity: '1,5' })?.quantity).toBe(1.5);
  });

  it('ganzer Weg: Sonstiges → Milchprodukte speichern, Artikel erneut hinzufügen landet gleich richtig', async () => {
    const db = openDb();
    await ensureShoppingDefaults(db, ctx);
    const listId = defaultListId(HOUSEHOLD);
    const added = await addToList(db, ctx, listId, 'Joghurt');
    if (added.status !== 'added') throw new Error('nicht angelegt');
    const sonstiges = presetCategoryId(HOUSEHOLD, 'sonstiges');
    const milch = presetCategoryId(HOUSEHOLD, 'milch');
    expect(added.entry.category_id).toBe(sonstiges);

    const patch = entryPatchFromForm({ ...base, quantity: '', unit: '', initialCategoryId: sonstiges, categoryId: milch });
    await updateEntry(db, added.entry.id, patch!);
    expect((await entriesOf(db, listId))[0]!.category_id).toBe(milch);
    expect(((await db.rows('items').get(added.item.id)) as ItemRow).category_id).toBe(milch);

    await setChecked(db, added.entry.id, true, USER);
    await finishShopping(db, listId);
    const again = await addToList(db, ctx, listId, 'Joghurt');
    expect(again.status).toBe('added');
    if (again.status === 'added') expect(again.entry.category_id).toBe(milch);
  });
});
