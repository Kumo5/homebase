import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { HomebaseDB } from '@/shared/db/database';
import { softDeleteRow } from '@/shared/db/repository';
import { createSyncEngine } from '@/shared/sync/engine';
import { FakeServer } from '@/shared/sync/testing/fakeServer';
import { defaultListId, itemId, presetCategoryId } from './ids';
import { cleanName, isSmallCorrection, nameKey, searchKey } from './names';
import { CATEGORY_PRESETS } from './presets';
import { parseQuickInput } from './quickInput';
import { rememberItem, seedCategoryPresets, setItemFavorite } from './repository';
import { favoriteItems, suggestItems } from './suggest';
import { catalogTables, type ItemRow } from './tables';
import { formatQuantity, unitFromText } from './units';

const USER = '11111111-1111-4111-8111-111111111111';
const HOUSEHOLD = '22222222-2222-4222-8222-222222222222';
const ctx = { userId: USER, householdId: HOUSEHOLD };

let counter = 0;
const openDbs: HomebaseDB[] = [];
function openDb() {
  const db = new HomebaseDB(`catalog-test-${++counter}`, catalogTables);
  openDbs.push(db);
  return db;
}
afterEach(async () => {
  for (const db of openDbs.splice(0)) {
    db.close();
    await db.delete();
  }
});

describe('feste IDs', () => {
  it('Artikel-ID wie in der Datenbank (Prüfregel items_feste_id, Werte aus Supabase berechnet)', () => {
    expect(itemId(HOUSEHOLD, 'milch')).toBe('f06bac8e-7190-52e5-a545-b199ffbad9c2');
    expect(itemId(HOUSEHOLD, 'äpfel')).toBe('fae3b65f-6bab-5bbb-87b6-e03ab9616fa0');
    expect(itemId(HOUSEHOLD.toUpperCase(), 'milch')).toBe(itemId(HOUSEHOLD, 'milch'));
  });

  it('gleicher Name in anderer Schreibweise = derselbe Artikel, anderer Haushalt = andere ID', () => {
    expect(itemId(HOUSEHOLD, nameKey('  Bio   MILCH '))).toBe(itemId(HOUSEHOLD, nameKey('bio milch')));
    expect(itemId('33333333-3333-4333-8333-333333333333', 'milch')).not.toBe(itemId(HOUSEHOLD, 'milch'));
    expect(presetCategoryId(HOUSEHOLD, 'milch')).not.toBe(itemId(HOUSEHOLD, 'milch'));
    expect(defaultListId(HOUSEHOLD)).toBe(defaultListId(HOUSEHOLD));
  });
});

describe('Namen', () => {
  it('räumt Leerzeichen auf und bildet den Schlüssel', () => {
    expect(cleanName('  Milch   3,5 % ')).toBe('Milch 3,5 %');
    expect(nameKey('Äpfel')).toBe('äpfel');
    expect(searchKey('Äpfel Süß')).toBe('apfel suss');
  });

  it('Umbenennen nur bei kleinen Korrekturen', () => {
    expect(isSmallCorrection('milch', 'Milch')).toBe(true);
    expect(isSmallCorrection('Bio  Milch', 'Bio Milch')).toBe(true);
    expect(isSmallCorrection('Milch', 'Hafermilch')).toBe(false);
    expect(isSmallCorrection('Milch', '   ')).toBe(false);
  });
});

describe('Schnelleingabe', () => {
  it.each([
    ['2 kg Äpfel', { name: 'Äpfel', quantity: 2, unit: 'kg' }],
    ['2kg Äpfel', { name: 'Äpfel', quantity: 2, unit: 'kg' }],
    ['1,5 l Milch', { name: 'Milch', quantity: 1.5, unit: 'l' }],
    ['3 Zitronen', { name: 'Zitronen', quantity: 3, unit: null }],
    ['2x Joghurt', { name: 'Joghurt', quantity: 2, unit: null }],
    ['3 rote Zwiebeln', { name: 'rote Zwiebeln', quantity: 3, unit: null }],
    ['Äpfel 2 kg', { name: 'Äpfel', quantity: 2, unit: 'kg' }],
    ['Eier 10', { name: 'Eier', quantity: 10, unit: null }],
    ['2 Packungen Nudeln', { name: 'Nudeln', quantity: 2, unit: 'Packung' }],
    ['Milch 3,5 %', { name: 'Milch 3,5 %', quantity: null, unit: null }],
    ['Brot', { name: 'Brot', quantity: null, unit: null }],
    ['0 Brot', { name: '0 Brot', quantity: null, unit: null }],
  ])('„%s“', (text, expected) => {
    expect(parseQuickInput(text)).toEqual(expected);
  });

  it('Einheiten und Mengen anzeigen', () => {
    expect(unitFromText('Liter')).toBe('l');
    expect(unitFromText('Stk.')).toBe('Stück');
    expect(unitFromText('Zitronen')).toBeNull();
    expect(formatQuantity(1.5, 'kg')).toBe('1,5 kg');
    expect(formatQuantity(3, null)).toBe('3');
    expect(formatQuantity(3, 'Stück')).toBe('3');
    expect(formatQuantity(null, 'Packung')).toBe('Packung');
    expect(formatQuantity(null, null)).toBe('');
  });
});

describe('Vorschläge', () => {
  const item = (name: string, extra: Partial<ItemRow> = {}) =>
    ({ id: name, name, is_favorite: false, use_count: 0, last_used_at: null, deleted_at: null, ...extra }) as ItemRow;
  const items = [
    item('Apfelsaft', { use_count: 9 }),
    item('Äpfel', { use_count: 2 }),
    item('Bratapfel'),
    item('Grüne Äpfel'),
    item('Apfelmus', { is_favorite: true }),
    item('Ananas', { deleted_at: '2026-01-01T00:00:00Z' }),
  ];

  it('Anfang vor Wortanfang vor „irgendwo“, Favoriten und Häufigkeit zuerst, Gelöschte nie', () => {
    expect(suggestItems(items, 'apfel').map((i) => i.name)).toEqual([
      'Apfelmus',
      'Apfelsaft',
      'Äpfel',
      'Grüne Äpfel',
      'Bratapfel',
    ]);
    expect(suggestItems(items, 'ana')).toEqual([]);
    expect(suggestItems(items, '   ')).toEqual([]);
  });

  it('Favoriten für die Schnellauswahl', () => {
    expect(favoriteItems(items).map((i) => i.name)).toEqual(['Apfelmus']);
  });
});

describe('Katalog in der lokalen Datenbank', () => {
  it('vorbelegte Kategorien nur einmal, mit festen IDs', async () => {
    const db = openDb();
    expect(await seedCategoryPresets(db, ctx)).toBe(true);
    expect(await seedCategoryPresets(db, ctx)).toBe(false);
    const rows = await db.rows('categories').toArray();
    expect(rows).toHaveLength(CATEGORY_PRESETS.length);
    expect(rows.map((r) => r.id)).toContain(presetCategoryId(HOUSEHOLD, 'obst-gemuese'));
  });

  it('Artikel merken: neu, wieder benutzt, nach Löschen wiederhergestellt', async () => {
    const db = openDb();
    await seedCategoryPresets(db, ctx);
    const first = await rememberItem(db, ctx, { name: '  Milch ' });
    expect(first).toMatchObject({ id: itemId(HOUSEHOLD, 'milch'), name: 'Milch', use_count: 1 });
    expect(first.category_id).toBe(presetCategoryId(HOUSEHOLD, 'sonstiges'));

    await setItemFavorite(db, first.id, true);
    const again = await rememberItem(db, ctx, { name: 'milch' });
    expect(again).toMatchObject({ id: first.id, name: 'Milch', use_count: 2, is_favorite: true });

    await softDeleteRow(db, 'items', first.id);
    const restored = await rememberItem(db, ctx, { name: 'MILCH' });
    expect(restored.deleted_at).toBeNull();
    expect(await db.rows('items').count()).toBe(1);
  });

  it('zwei Geräte legen offline denselben Artikel an: eine Zeile, keine Duplikate', async () => {
    const server = new FakeServer(
      Object.fromEntries(catalogTables.map((t) => [t.name, ['household_id', 'name_key', 'created_by', 'created_at']])),
      Object.fromEntries(catalogTables.map((t) => [t.name, t.references ?? {}])),
    );
    const devices = [openDb(), openDb()].map((db) => ({
      db,
      engine: createSyncEngine({
        db,
        transport: server.transportFor(USER),
        tables: catalogTables,
        getHouseholdIds: () => [HOUSEHOLD],
      }),
    }));
    for (const d of devices) {
      await seedCategoryPresets(d.db, ctx);
      await rememberItem(d.db, ctx, { name: 'Milch' });
    }
    for (const d of devices) expect((await d.engine.sync()).ok).toBe(true);
    await devices[0]!.engine.sync();

    expect(server.table('items').size).toBe(1);
    expect(server.table('categories').size).toBe(CATEGORY_PRESETS.length);
    for (const d of devices) expect(await d.db.rows('items').count()).toBe(1);
  });
});
