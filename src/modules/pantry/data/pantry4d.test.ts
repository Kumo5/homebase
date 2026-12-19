import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { parseQuickInput } from '@/shared/catalog/quickInput';
import { renameItem, setItemShelfLife } from '@/shared/catalog/repository';
import { catalogTables, type ItemRow } from '@/shared/catalog/tables';
import { formatQuantity, unitFromText } from '@/shared/catalog/units';
import { HomebaseDB } from '@/shared/db/database';
import { applyImageDraft, undoImageChange } from '@/shared/files/store';
import type { PreparedImage } from '@/shared/files/types';
import { shoppingTables } from '@/modules/shopping/data/tables';
import { parseShelfLife, usageKind } from '../components/StockEditSheet';
import { addDays, localDateOf, suggestedExpiry } from './expiry';
import { countedAmount } from './minimums';
import {
  addStock,
  bookPurchases,
  ensurePantryDefaults,
  markThrownAway,
  markUsedUp,
  markUsedUpMany,
  presetLocationId,
  quantityWithLeft,
  restoreStock,
  saveLocation,
  takeOne,
} from './repository';
import { pantryTables, type LocationRow, type StockRow } from './tables';
import { thrownAwayStats, tileLocations, toStockViews } from './views';

const USER = '11111111-1111-4111-8111-111111111111';
const HOUSEHOLD = '22222222-2222-4222-8222-222222222222';
const ctx = { userId: USER, householdId: HOUSEHOLD };
const tables = [...catalogTables, ...shoppingTables, ...pantryTables];

let counter = 0;
const openDbs: HomebaseDB[] = [];
function openDb() {
  const db = new HomebaseDB(`pantry4d-test-${++counter}`, tables);
  openDbs.push(db);
  return db;
}
afterEach(async () => {
  for (const db of openDbs.splice(0)) {
    db.close();
    await db.delete();
  }
});

// Mittags (UTC), damit der lokale Kalendertag in jeder Zeitzone von Europa derselbe ist
const day = (d: number, minute = 0) => new Date(Date.UTC(2026, 11, d, 12, minute));
const TODAY = '2026-12-19';
const FRIDGE = presetLocationId(HOUSEHOLD, 'kuehlschrank');
const FREEZER = presetLocationId(HOUSEHOLD, 'gefrierschrank');
const image = (byte: number): PreparedImage => ({ data: new Uint8Array([byte]).buffer, type: 'image/webp', ext: 'webp' });

async function row(db: HomebaseDB, id: string) {
  return (await db.rows('pantry_stock').get(id)) as StockRow;
}
async function add(db: HomebaseDB, text: string, location?: string | null, now = day(19)) {
  const result = await addStock(db, ctx, parseQuickInput(text), location, now);
  if (!result) throw new Error('leer');
  return result;
}

describe('4d: Mehrzahl bei Einheiten', () => {
  it('zeigt die Mehrzahl außer bei genau 1; Becher, Beutel, Bund und Maße bleiben gleich', () => {
    expect(formatQuantity(2, 'Dose')).toBe('2 Dosen');
    expect(formatQuantity(3, 'Packung')).toBe('3 Packungen');
    expect(formatQuantity(2, 'Flasche')).toBe('2 Flaschen');
    expect(formatQuantity(2, 'Glas')).toBe('2 Gläser');
    expect(formatQuantity(2, 'Netz')).toBe('2 Netze');
    expect(formatQuantity(2.5, 'Packung')).toBe('2,5 Packungen');
    expect(formatQuantity(1, 'Dose')).toBe('1 Dose');
    expect(formatQuantity(null, 'Packung')).toBe('Packung');
    expect(formatQuantity(2, 'Becher')).toBe('2 Becher');
    expect(formatQuantity(2, 'Bund')).toBe('2 Bund');
    expect(formatQuantity(2, 'Beutel')).toBe('2 Beutel');
    expect(formatQuantity(2, 'kg')).toBe('2 kg');
    expect(formatQuantity(3, 'Tüte')).toBe('3 Tüte'); // eigene Einheit: unverändert
  });

  it('Schnelleingabe versteht die Mehrzahl und speichert die Einzahl', () => {
    expect(unitFromText('Netze')).toBe('Netz');
    expect(parseQuickInput('2 Dosen Bohnen')).toMatchObject({ quantity: 2, unit: 'Dose', name: 'Bohnen' });
    expect(parseQuickInput('3 Gläser Honig')).toMatchObject({ quantity: 3, unit: 'Glas', name: 'Honig' });
  });
});

describe('4d: Verbrauch je nach Einheit', () => {
  it('g/kg/ml/l = Wiegen/Messen, alles andere zählt', () => {
    for (const u of ['g', 'kg', 'ml', 'l']) expect(usageKind(u)).toBe('measure');
    for (const u of [null, 'Packung', 'Dose', 'Flasche', 'Glas', 'Becher', 'Beutel', 'Bund', 'Netz', 'Tüte'])
      expect(usageKind(u)).toBe('count');
  });

  it('„Noch übrig“ gilt für ein angebrochenes Stück', () => {
    expect(quantityWithLeft(3, 0.5)).toBe(2.5);
    expect(quantityWithLeft(1, 0.75)).toBe(0.75);
    expect(quantityWithLeft(2.5, 0.25)).toBe(2.25);
    expect(quantityWithLeft(6, 0.25)).toBe(5.25);
    expect(quantityWithLeft(0.5, 0.25)).toBe(0.25);
  });

  it('der Mindestbestand zählt Angebrochenes anteilig', () => {
    const rows = [{ quantity: 2.5, unit: 'Packung', deleted_at: null }];
    expect(countedAmount(rows, { unit: 'Packung' })).toBe(2.5);
  });
});

describe('4d: Weggeworfen', () => {
  it('merkt sich, wie ein Posten gegangen ist; Rückgängig leert beides', async () => {
    const db = openDb();
    const a = await add(db, 'Joghurt');
    const b = await add(db, 'Sahne');
    await markThrownAway(db, a.stock.id, day(19, 1));
    await markUsedUp(db, b.stock.id, day(19, 1));
    expect(await row(db, a.stock.id)).toMatchObject({ outcome: 'weggeworfen' });
    expect((await row(db, a.stock.id)).deleted_at).not.toBeNull();
    expect(await row(db, b.stock.id)).toMatchObject({ outcome: 'aufgebraucht' });

    await restoreStock(db, a.stock, day(19, 2));
    expect(await row(db, a.stock.id)).toMatchObject({ outcome: null, deleted_at: null });
  });

  it('„−1“ beim letzten Stück zählt als aufgebraucht; Auswahl kann wegwerfen', async () => {
    const db = openDb();
    const a = await add(db, '1 Dose Mais');
    const b = await add(db, 'Brot');
    await takeOne(db, a.stock.id, day(19, 1));
    expect(await row(db, a.stock.id)).toMatchObject({ outcome: 'aufgebraucht' });
    await markUsedUpMany(db, [b.stock.id], day(19, 1), 'weggeworfen');
    expect(await row(db, b.stock.id)).toMatchObject({ outcome: 'weggeworfen' });
  });

  it('„Oft weggeworfen“: 90 Tage, am häufigsten zuerst, beim gültigen Artikel nach dem Umbenennen', async () => {
    const db = openDb();
    const old = await add(db, 'Salat', null, day(1));
    await markThrownAway(db, old.stock.id, new Date(Date.UTC(2026, 7, 1, 12))); // August: älter als 90 Tage
    for (const m of [1, 2]) {
      const s = await add(db, 'Salat', null, day(10, m));
      await markThrownAway(db, s.stock.id, day(12, m));
    }
    const k = await add(db, 'Koriander', null, day(10));
    await markThrownAway(db, k.stock.id, day(18));
    const used = await add(db, 'Brot', null, day(10));
    await markUsedUp(db, used.stock.id, day(11));
    // Koriander umbenennen: zählt dann beim neuen Namen
    await renameItem(db, ctx, k.item.id, 'Petersilie', day(19));

    const rows = (await db.rows('pantry_stock').toArray()) as StockRow[];
    const items = (await db.rows('items').toArray()) as ItemRow[];
    const stats = thrownAwayStats(rows, items, TODAY);
    expect(stats.map((s) => [s.name, s.count])).toEqual([
      ['Salat', 2],
      ['Petersilie', 1],
    ]);
    expect(stats[0]!.last).toBe('2026-12-12');
  });
});

describe('4d: Im Vorrat seit und Haltbarkeit', () => {
  it('neue Posten bekommen „Im Vorrat seit“ = heute; ältere zeigen das Anlegedatum', async () => {
    const db = openDb();
    const a = await add(db, 'Erbsen', FREEZER, day(19));
    expect(a.stock.stored_on).toBe(localDateOf(day(19).toISOString()));
    const old = { ...a.stock, stored_on: undefined, created_at: day(5).toISOString() };
    const views = toStockViews([old], [a.item], TODAY);
    expect(views[0]!.storedOn).toBe(localDateOf(day(5).toISOString()));
  });

  it('mit Haltbarkeit wird das Ablaufdatum vorgeschlagen (Schnelleingabe und Einbuchen)', async () => {
    const db = openDb();
    const first = await add(db, 'Hackfleisch', FRIDGE, day(19));
    expect(first.stock.expires_on).toBeNull();
    await setItemShelfLife(db, first.item.id, 2, day(19, 1));
    const second = await add(db, 'Hackfleisch', FRIDGE, day(19, 2));
    expect(second.stock.expires_on).toBe(addDays(localDateOf(day(19).toISOString()), 2));
    const [booked] = await bookPurchases(db, ctx, [{ itemId: first.item.id, quantity: 500, unit: 'g', locationId: FRIDGE }], day(19, 3));
    expect((await row(db, booked!)).expires_on).toBe(second.stock.expires_on);
  });

  it('die Haltbarkeit zieht beim Umbenennen mit um', async () => {
    const db = openDb();
    const a = await add(db, 'Joghurt');
    await setItemShelfLife(db, a.item.id, 14, day(19, 1));
    const renamed = await renameItem(db, ctx, a.item.id, 'Naturjoghurt', day(19, 2));
    expect(renamed.status).toBe('moved');
    if (renamed.status === 'moved') expect(renamed.item.shelf_life_days).toBe(14);
  });

  it('Rechenhilfen: Tage addieren (auch über Monats- und Jahresende), Eingabe der Haltbarkeit', () => {
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(suggestedExpiry('2026-12-19', 7)).toBe('2026-12-26');
    expect(suggestedExpiry('2026-12-19', null)).toBeNull();
    expect(parseShelfLife(' 7 ')).toBe(7);
    expect(parseShelfLife('')).toBeNull();
    expect(parseShelfLife('0')).toBeUndefined();
    expect(parseShelfLife('1,5')).toBeUndefined();
    expect(parseShelfLife('3651')).toBeUndefined();
  });
});

describe('4d: Gesamtbild je Lagerort', () => {
  it('liegt im Ordner „vorrat“, merkt sich den Zeitpunkt; Rückgängig setzt beides zurück', async () => {
    const db = openDb();
    await ensurePantryDefaults(db, ctx, day(19));
    const fridge = (await db.rows('storage_locations').get(FRIDGE)) as LocationRow;
    const { imageChange } = await saveLocation(db, ctx, fridge, 'Kühlschrank', { kind: 'new', image: image(1) }, day(19, 5));
    const after = (await db.rows('storage_locations').get(FRIDGE)) as LocationRow;
    expect(after.image_path).toMatch(new RegExp(`^${HOUSEHOLD}/vorrat/[0-9a-f-]{36}\\.webp$`));
    expect(after.image_taken_at).toBe(day(19, 5).toISOString());

    // Bild entfernen leert auch den Zeitpunkt (Regel der Datenbank: Zeitpunkt nur mit Bild)
    const removed = await applyImageDraft(
      db,
      { table: 'storage_locations', id: FRIDGE, householdId: HOUSEHOLD, folder: 'vorrat', stampColumn: 'image_taken_at' },
      { kind: 'remove' },
      day(19, 6),
    );
    expect((await db.rows('storage_locations').get(FRIDGE)) as LocationRow).toMatchObject({ image_path: null, image_taken_at: null });

    await undoImageChange(db, removed!, day(19, 7));
    expect((await db.rows('storage_locations').get(FRIDGE)) as LocationRow).toMatchObject({
      image_path: after.image_path,
      image_taken_at: day(19, 5).toISOString(),
    });
    await undoImageChange(db, imageChange!, day(19, 8));
    expect((await db.rows('storage_locations').get(FRIDGE)) as LocationRow).toMatchObject({ image_path: null, image_taken_at: null });
  });

  it('neuer Lagerort mit Bild in einem Schritt', async () => {
    const db = openDb();
    const { location, imageChange } = await saveLocation(db, ctx, null, ' Garage ', { kind: 'new', image: image(2) }, day(19));
    expect(location.name).toBe('Garage');
    expect(imageChange?.current).toContain('/vorrat/');
  });
});

describe('4d: Startseiten-Kachel', () => {
  it('zeigt die ersten Lagerorte mit Punkt bei bald Ablaufendem, „Ohne Lagerort“ zuletzt', async () => {
    const db = openDb();
    await ensurePantryDefaults(db, ctx, day(19));
    const a = await add(db, 'Sahne', FRIDGE);
    await add(db, 'Reis', null);
    const stock = [{ ...a.stock, expires_on: '2026-12-20' }, ...((await db.rows('pantry_stock').toArray()) as StockRow[]).filter((s) => s.id !== a.stock.id)];
    const locs = ((await db.rows('storage_locations').toArray()) as LocationRow[]).sort((x, y) => x.sort_order - y.sort_order);
    const views = toStockViews(stock, (await db.rows('items').toArray()) as ItemRow[], TODAY);

    const all = tileLocations(views, locs, TODAY, 'Ohne Lagerort');
    expect(all.locations.map((l) => [l.name, l.attention])).toEqual([
      ['Kühlschrank', true],
      ['Gefrierschrank', false],
      ['Vorratsschrank', false],
      ['Keller', false],
      ['Ohne Lagerort', false],
    ]);
    expect(all.more).toBe(false);
    const few = tileLocations(views, locs, TODAY, 'Ohne Lagerort', 3);
    expect(few.locations).toHaveLength(3);
    expect(few.more).toBe(true);
  });
});
