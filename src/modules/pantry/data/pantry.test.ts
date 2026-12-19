import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { parseQuickInput } from '@/shared/catalog/quickInput';
import { renameItem } from '@/shared/catalog/repository';
import { catalogTables, type ItemRow } from '@/shared/catalog/tables';
import { HomebaseDB } from '@/shared/db/database';
import { buildExport } from '@/shared/db/exportData';
import { checkUploadOrder } from '@/shared/sync/engine';
import { shoppingTables } from '@/modules/shopping/data/tables';
import { BOOTSTRAP_UPDATED_AT } from '@/shared/sync/time';
import { daysUntil, expiryState, localToday } from './expiry';
import {
  addStock,
  canTakeOne,
  createLocation,
  deleteLocation,
  ensurePantryDefaults,
  markUsedUp,
  markUsedUpMany,
  moveStocks,
  presetLocationId,
  reorderLocations,
  restoreStock,
  restoreStockLocations,
  restoreStocks,
  takeAmount,
  takeOne,
  updateStock,
} from './repository';
import { pantryTables, type LocationRow, type StockRow } from './tables';
import { expiringStock, groupStock, repairMergedStock, summarizeLocations, toStockViews } from './views';
import { readPantryPrefs, writePantryPrefs } from './prefs';
import { computeSubtraction, subtractUnits } from '../components/StockEditSheet';
import type { CategoryRow } from '@/shared/catalog/tables';

const USER = '11111111-1111-4111-8111-111111111111';
const HOUSEHOLD = '22222222-2222-4222-8222-222222222222';
const OTHER_HOUSEHOLD = '33333333-3333-4333-8333-333333333333';
const ctx = { userId: USER, householdId: HOUSEHOLD };
// Mindestbestände verweisen auf Einkaufslisten (0009) → Einkauf muss vorher hochgeladen werden
const tables = [...catalogTables, ...shoppingTables, ...pantryTables];

let counter = 0;
const openDbs: HomebaseDB[] = [];
function openDb() {
  const db = new HomebaseDB(`pantry-test-${++counter}`, tables);
  openDbs.push(db);
  return db;
}
afterEach(async () => {
  for (const db of openDbs.splice(0)) {
    db.close();
    await db.delete();
  }
});

const at = (minute: number) => new Date(Date.UTC(2026, 11, 16, 12, minute));
const TODAY = '2026-12-16';
const FRIDGE = presetLocationId(HOUSEHOLD, 'kuehlschrank');
const CELLAR = presetLocationId(HOUSEHOLD, 'keller');

async function stock(db: HomebaseDB) {
  return (await db.rows('pantry_stock').toArray()) as StockRow[];
}
async function locations(db: HomebaseDB) {
  return (await db.rows('storage_locations').toArray()) as LocationRow[];
}
async function items(db: HomebaseDB) {
  return (await db.rows('items').toArray()) as ItemRow[];
}
async function add(db: HomebaseDB, text: string, location?: string | null, now = at(1)) {
  const result = await addStock(db, ctx, parseQuickInput(text), location, now);
  if (!result) throw new Error('leer');
  return result;
}

describe('Vorrat: Tabellen', () => {
  it('Upload-Reihenfolge: Katalog vor Lagerorten vor Posten', () => {
    expect(() => checkUploadOrder(tables)).not.toThrow();
    expect(() => checkUploadOrder([...catalogTables, pantryTables[1]!, pantryTables[0]!])).toThrow();
  });
});

describe('Vorrat: Lagerorte', () => {
  it('Vorlagen genau einmal, mit festen IDs und sehr alter Änderungszeit (zwei Geräte → gleiche Zeilen)', async () => {
    const a = openDb();
    const b = openDb();
    expect(await ensurePantryDefaults(a, ctx, at(0))).toBe(true);
    expect(await ensurePantryDefaults(a, ctx, at(1))).toBe(false);
    await ensurePantryDefaults(b, ctx, at(5));
    const la = (await locations(a)).sort((x, y) => x.sort_order - y.sort_order);
    const lb = (await locations(b)).sort((x, y) => x.sort_order - y.sort_order);
    expect(la.map((l) => l.name)).toEqual(['Kühlschrank', 'Gefrierschrank', 'Vorratsschrank', 'Keller']);
    expect(la.map((l) => l.id)).toEqual(lb.map((l) => l.id));
    expect(la[0]!.id).toBe(FRIDGE);
    expect(la.every((l) => l.updated_at === BOOTSTRAP_UPDATED_AT)).toBe(true);
    // anderer Haushalt → andere IDs
    expect(presetLocationId(OTHER_HOUSEHOLD, 'kuehlschrank')).not.toBe(FRIDGE);
  });

  it('keine Vorlagen mehr, wenn alle Lagerorte gelöscht wurden', async () => {
    const db = openDb();
    await ensurePantryDefaults(db, ctx, at(0));
    for (const l of await locations(db)) await deleteLocation(db, l.id, at(1));
    expect(await ensurePantryDefaults(db, ctx, at(2))).toBe(false);
    expect((await locations(db)).every((l) => l.deleted_at)).toBe(true);
  });

  it('neuer Lagerort kommt ans Ende, Reihenfolge lässt sich ändern', async () => {
    const db = openDb();
    await ensurePantryDefaults(db, ctx, at(0));
    const pantry = await createLocation(db, ctx, '  Speise   kammer ', at(1));
    expect(pantry.name).toBe('Speise kammer');
    const all = (await locations(db)).sort((x, y) => x.sort_order - y.sort_order);
    expect(all.at(-1)!.id).toBe(pantry.id);
    await reorderLocations(db, HOUSEHOLD, [pantry.id, FRIDGE], at(2));
    const after = (await locations(db)).sort((x, y) => x.sort_order - y.sort_order).map((l) => l.id);
    // Speisekammer und Kühlschrank tauschen die Plätze, alle anderen bleiben
    expect(after[0]).toBe(pantry.id);
    expect(after.at(-1)).toBe(FRIDGE);
  });
});

describe('Vorrat: Posten', () => {
  it('jeder Kauf ist ein eigener Posten; der Artikel kommt in den gemeinsamen Katalog', async () => {
    const db = openDb();
    await ensurePantryDefaults(db, ctx, at(0));
    const first = await add(db, '2 l Milch', FRIDGE);
    const second = await add(db, 'milch', FRIDGE, at(2));
    expect(first.item.id).toBe(second.item.id);
    const rows = await stock(db);
    expect(rows).toHaveLength(2);
    expect(rows.find((r) => r.id === first.stock.id)).toMatchObject({ quantity: 2, unit: 'l', location_id: FRIDGE, household_id: HOUSEHOLD });
    expect((await items(db)).filter((i) => i.name === 'Milch')).toHaveLength(1);
  });

  it('ohne gewählten Lagerort: der Ort, an dem der Artikel zuletzt lag (sonst ohne)', async () => {
    const db = openDb();
    await ensurePantryDefaults(db, ctx, at(0));
    expect((await add(db, 'Butter', undefined, at(1))).stock.location_id).toBeNull();
    await add(db, 'Butter', FRIDGE, at(2));
    expect((await add(db, 'Butter', undefined, at(3))).stock.location_id).toBe(FRIDGE);
    // gelöschter Ort zählt nicht
    await deleteLocation(db, FRIDGE, at(4));
    expect((await add(db, 'Butter', undefined, at(5))).stock.location_id).toBeNull();
    // ausdrücklich „ohne Lagerort“ bleibt ohne
    expect((await add(db, 'Käse', null, at(6))).stock.location_id).toBeNull();
  });

  it('„−1“ zählt herunter, beim letzten Stück ist der Posten aufgebraucht; Rückgängig stellt ihn wieder her', async () => {
    const db = openDb();
    const { stock: row } = await add(db, '2 Joghurt');
    const first = await takeOne(db, row.id, at(2));
    expect(first?.status).toBe('decreased');
    expect((await db.rows('pantry_stock').get(row.id))?.quantity).toBe(1);
    const second = await takeOne(db, row.id, at(3));
    expect(second?.status).toBe('usedUp');
    expect((await db.rows('pantry_stock').get(row.id))?.deleted_at).toBeTruthy();
    await restoreStock(db, second!.previous, at(4));
    const back = (await db.rows('pantry_stock').get(row.id)) as StockRow;
    expect(back.deleted_at).toBeNull();
    expect(back.quantity).toBe(1);
  });

  it('„−1“ gibt es nicht bei g/ml, ohne Menge oder unter 1', () => {
    expect(canTakeOne({ quantity: 3, unit: null })).toBe(true);
    expect(canTakeOne({ quantity: 2, unit: 'l' })).toBe(true);
    expect(canTakeOne({ quantity: 500, unit: 'g' })).toBe(false);
    expect(canTakeOne({ quantity: 250, unit: 'ml' })).toBe(false);
    expect(canTakeOne({ quantity: null, unit: null })).toBe(false);
    expect(canTakeOne({ quantity: 0.5, unit: 'kg' })).toBe(false);
  });

  it('Aufgebraucht und Bearbeiten (Notiz wird gekürzt, leer = null)', async () => {
    const db = openDb();
    const { stock: row } = await add(db, 'Quark');
    await updateStock(db, row.id, { expires_on: '2026-12-18', note: '   ', location_id: CELLAR }, at(2));
    expect(await db.rows('pantry_stock').get(row.id)).toMatchObject({ expires_on: '2026-12-18', note: null, location_id: CELLAR });
    await markUsedUp(db, row.id, at(3));
    expect((await db.rows('pantry_stock').get(row.id))?.deleted_at).toBeTruthy();
    expect(await takeOne(db, row.id, at(4))).toBeNull();
  });
});

describe('Vorrat: Ablaufdatum', () => {
  it('abgelaufen / bald (bis 3 Tage) / ok', () => {
    expect(daysUntil('2026-12-17', TODAY)).toBe(1);
    expect(daysUntil('2027-01-01', '2026-12-31')).toBe(1);
    expect(expiryState('2026-12-15', TODAY)).toBe('expired');
    expect(expiryState(TODAY, TODAY)).toBe('soon');
    expect(expiryState('2026-12-19', TODAY)).toBe('soon');
    expect(expiryState('2026-12-20', TODAY)).toBe('ok');
    expect(expiryState(null, TODAY)).toBeNull();
    expect(localToday(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05');
  });
});

describe('Vorrat: Anzeige', () => {
  it('nach Lagerort gruppiert, früh Ablaufendes zuerst, „Ohne Lagerort“ (auch gelöschter Ort) am Ende; Filter', async () => {
    const db = openDb();
    await ensurePantryDefaults(db, ctx, at(0));
    const extra = await createLocation(db, ctx, 'Garage', at(0));
    const a = await add(db, 'Milch', FRIDGE);
    const b = await add(db, 'Sahne', FRIDGE);
    const c = await add(db, 'Apfelsaft', CELLAR);
    const d = await add(db, 'Reis', null);
    const e = await add(db, 'Öl', extra.id);
    await updateStock(db, a.stock.id, { expires_on: '2026-12-25' }, at(2));
    await updateStock(db, b.stock.id, { expires_on: '2026-12-17' }, at(2));
    await updateStock(db, c.stock.id, { expires_on: '2026-12-10' }, at(2));
    await deleteLocation(db, extra.id, at(3));
    const locs = (await locations(db)).filter((l) => !l.deleted_at).sort((x, y) => x.sort_order - y.sort_order);
    const views = toStockViews(await stock(db), await items(db), TODAY);

    const groups = groupStock(views, locs, { location: null, expiring: false }, TODAY);
    expect(groups.map((g) => g.location?.name ?? 'ohne')).toEqual(['Kühlschrank', 'Keller', 'ohne']);
    expect(groups[0]!.rows.map((r) => r.name)).toEqual(['Sahne', 'Milch']);
    expect(groups[2]!.rows.map((r) => r.id).sort()).toEqual([d.stock.id, e.stock.id].sort());

    const soon = groupStock(views, locs, { location: null, expiring: true }, TODAY);
    expect(soon.flatMap((g) => g.rows.map((r) => r.name))).toEqual(['Sahne', 'Apfelsaft']);
    expect(groupStock(views, locs, { location: 'none', expiring: false }, TODAY)).toHaveLength(1);
    expect(groupStock(views, locs, { location: CELLAR, expiring: false }, TODAY)[0]!.rows[0]!.name).toBe('Apfelsaft');
    expect(groupStock(views, locs, { location: null, expiring: false, query: 'sah' }, TODAY)[0]!.rows).toHaveLength(1);

    const tile = expiringStock(views, TODAY, 1);
    expect(tile.rows.map((r) => r.name)).toEqual(['Apfelsaft']);
    expect(tile.more).toBe(true);
  });
});

describe('Vorrat 4c: Sortierung, Übersicht, Auswahl, Teilmengen', () => {
  it('Sortierung nach Name und nach Kategorie (Kategorie-Reihenfolge, „Ohne Kategorie“ zuletzt)', async () => {
    const db = openDb();
    await ensurePantryDefaults(db, ctx, at(0));
    const a = await add(db, 'Sahne', FRIDGE);
    await add(db, 'Apfel', FRIDGE);
    const c = await add(db, 'Milch', CELLAR);
    await updateStock(db, a.stock.id, { expires_on: '2026-12-17' }, at(2));
    const locs = (await locations(db)).filter((l) => !l.deleted_at).sort((x, y) => x.sort_order - y.sort_order);
    const views = toStockViews(await stock(db), await items(db), TODAY).map((v) =>
      v.id === a.stock.id ? { ...v, categoryId: 'k2' } : v.id === c.stock.id ? { ...v, categoryId: 'k1' } : v,
    );
    const all = { location: null, expiring: false };
    expect(groupStock(views, locs, all, TODAY)[0]!.rows.map((r) => r.name)).toEqual(['Sahne', 'Apfel']);
    expect(groupStock(views, locs, all, TODAY, { sort: 'name' })[0]!.rows.map((r) => r.name)).toEqual(['Apfel', 'Sahne']);
    const cats = [
      { id: 'k1', name: 'Milchprodukte' },
      { id: 'k2', name: 'Kühlung' },
    ] as CategoryRow[];
    const byCat = groupStock(views, locs, all, TODAY, { sort: 'kategorie', categories: cats });
    expect(byCat.map((g) => g.category?.name ?? 'ohne')).toEqual(['Milchprodukte', 'Kühlung', 'ohne']);
    expect(byCat.every((g) => g.kind === 'category')).toBe(true);
    // Lagerort-Filter gilt auch nach Kategorie
    expect(groupStock(views, locs, { location: CELLAR, expiring: false }, TODAY, { sort: 'kategorie', categories: cats })).toHaveLength(1);
  });

  it('Übersicht der Lagerorte: Anzahl und „läuft bald ab“; gelöschter Ort zählt zu „ohne“', async () => {
    const db = openDb();
    await ensurePantryDefaults(db, ctx, at(0));
    const a = await add(db, 'Milch', FRIDGE);
    await add(db, 'Sahne', FRIDGE);
    await add(db, 'Reis', null);
    await updateStock(db, a.stock.id, { expires_on: '2026-12-18' }, at(2));
    const locs = (await locations(db)).filter((l) => !l.deleted_at);
    const summary = summarizeLocations(toStockViews(await stock(db), await items(db), TODAY), locs, TODAY);
    expect(summary.get(FRIDGE)).toEqual({ count: 2, attention: true });
    expect(summary.get(null)).toEqual({ count: 1, attention: false });
    expect(summary.has(CELLAR)).toBe(false);
  });

  it('Auswahl: mehrere aufbrauchen und Lagerort ändern, jeweils mit Rückgängig', async () => {
    const db = openDb();
    await ensurePantryDefaults(db, ctx, at(0));
    const a = await add(db, '2 Milch', FRIDGE);
    const b = await add(db, 'Reis', null);
    const moved = await moveStocks(db, [a.stock.id, b.stock.id], CELLAR, at(2));
    expect(moved).toEqual([
      { id: a.stock.id, location_id: FRIDGE },
      { id: b.stock.id, location_id: null },
    ]);
    expect((await stock(db)).every((s) => s.location_id === CELLAR)).toBe(true);
    await restoreStockLocations(db, moved, at(3));
    expect((await db.rows('pantry_stock').get(a.stock.id))!.location_id).toBe(FRIDGE);

    const used = await markUsedUpMany(db, [a.stock.id, b.stock.id], at(4));
    expect(used).toHaveLength(2);
    expect((await stock(db)).every((s) => s.deleted_at)).toBe(true);
    await restoreStocks(db, used, at(5));
    expect((await stock(db)).every((s) => !s.deleted_at)).toBe(true);
    expect((await db.rows('pantry_stock').get(a.stock.id))!.quantity).toBe(2);
  });

  it('Teilmenge abziehen mit g↔kg; bei 0 aufgebraucht; andere Einheit oder ohne Menge geht nicht', async () => {
    const db = openDb();
    const rice = await add(db, '1 kg Reis', null);
    const r1 = await takeAmount(db, rice.stock.id, 200, 'g', at(2));
    expect(r1).toMatchObject({ status: 'decreased', rest: 0.8 });
    expect((await db.rows('pantry_stock').get(rice.stock.id))!.quantity).toBe(0.8);
    expect(await takeAmount(db, rice.stock.id, 1, 'Packung', at(3))).toBeNull();
    expect(await takeAmount(db, rice.stock.id, 0, 'g', at(3))).toBeNull();
    const r2 = await takeAmount(db, rice.stock.id, 1, 'kg', at(4));
    expect(r2?.status).toBe('usedUp');
    expect((await db.rows('pantry_stock').get(rice.stock.id))!.deleted_at).not.toBeNull();

    const eggs = await add(db, '10 Eier', null);
    expect((await takeAmount(db, eggs.stock.id, 4, null, at(5)))?.rest).toBe(6);
    const salt = await add(db, 'Salz', null);
    expect(await takeAmount(db, salt.stock.id, 1, null, at(6))).toBeNull();
    expect(subtractUnits('kg')).toEqual(['g', 'kg']);
    expect(subtractUnits('ml')).toEqual(['ml', 'l']);
    expect(subtractUnits('Dose')).toEqual(['Dose']);

    // Fehler vom Handy (2026-12-19): 1 kg Mehl, 250 g / 500 g / 0,5 kg / 0.5 kg; Komma, Punkt und Leerzeichen
    expect(computeSubtraction('1', 'kg', '250', 'g')).toEqual({ rest: 0.75 });
    expect(computeSubtraction('1', 'kg', '500', 'g')).toEqual({ rest: 0.5 });
    expect(computeSubtraction('1', 'kg', '0,5', 'kg')).toEqual({ rest: 0.5 });
    expect(computeSubtraction('1', 'kg', '0.5', 'kg')).toEqual({ rest: 0.5 });
    expect(computeSubtraction('1', 'kg', ' 250 ', 'g')).toEqual({ rest: 0.75 });
    expect(computeSubtraction('0,75', 'kg', '250', 'g')).toEqual({ rest: 0.5 });
    expect(computeSubtraction('1', 'kg', '2', 'kg')).toEqual({ rest: 0 });
    expect(computeSubtraction('1', 'kg', '', 'g')).toEqual({ error: 'take' });
    expect(computeSubtraction('1', 'kg', 'abc', 'g')).toEqual({ error: 'take' });
    expect(computeSubtraction('1', 'kg', '1', 'Dose')).toEqual({ error: 'take' });
    expect(computeSubtraction('', 'kg', '250', 'g')).toEqual({ error: 'quantity' });
  });

  it('Einstellungen je Gerät und Haushalt: Lagerort und Sortierung, Unsinn → Standard', () => {
    const store = new Map<string, string>();
    const fake = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
    const original = globalThis.localStorage;
    Object.defineProperty(globalThis, 'localStorage', { value: fake, configurable: true });
    try {
      expect(readPantryPrefs(HOUSEHOLD)).toEqual({ ort: null, sort: 'ablauf' });
      writePantryPrefs(HOUSEHOLD, { ort: FRIDGE, sort: 'name' });
      expect(readPantryPrefs(HOUSEHOLD)).toEqual({ ort: FRIDGE, sort: 'name' });
      expect(readPantryPrefs(OTHER_HOUSEHOLD)).toEqual({ ort: null, sort: 'ablauf' });
      store.set(`homebase.pantry.${HOUSEHOLD}`, '{"sort":"quatsch","ort":5}');
      expect(readPantryPrefs(HOUSEHOLD)).toEqual({ ort: null, sort: 'ablauf' });
    } finally {
      Object.defineProperty(globalThis, 'localStorage', { value: original, configurable: true });
    }
  });
});

describe('Vorrat: Umbenennen', () => {
  it('Posten folgen dem umbenannten Artikel, werden aber nicht zusammengelegt', async () => {
    const db = openDb();
    const a = await add(db, 'Joghurt natur', null, at(1));
    const b = await add(db, 'Joghurt', null, at(2));
    const result = await renameItem(db, ctx, a.item.id, 'Joghurt', at(3));
    expect(result.status).toBe('moved');
    expect(await repairMergedStock(db, HOUSEHOLD, at(4))).toBe(1);
    const rows = await stock(db);
    expect(rows).toHaveLength(2);
    expect(rows.every((r) => r.item_id === b.item.id)).toBe(true);
    expect(await repairMergedStock(db, HOUSEHOLD, at(5))).toBe(0);
    const views = toStockViews(rows, await items(db), TODAY);
    expect(views.map((v) => v.name)).toEqual(['Joghurt', 'Joghurt']);
  });
});

describe('Vorrat: Export', () => {
  it('Lagerorte und Posten stehen im Export, nur aus dem eigenen Haushalt', async () => {
    const db = openDb();
    await ensurePantryDefaults(db, ctx, at(0));
    await add(db, 'Mehl', FRIDGE);
    await addStock(db, { userId: USER, householdId: OTHER_HOUSEHOLD }, parseQuickInput('Fremd'), null, at(1));
    const data = await buildExport(db, tables, HOUSEHOLD, USER);
    const json = JSON.stringify(data);
    expect(json).toContain('storage_locations');
    expect(json).toContain('pantry_stock');
    expect(json).toContain(FRIDGE);
    expect(json).not.toContain(OTHER_HOUSEHOLD);
  });
});
