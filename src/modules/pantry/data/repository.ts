import { v5 } from 'uuid';
import type { QuickInput } from '@/shared/catalog/quickInput';
import { reorderWithSlots, SORT_STEP } from '@/shared/catalog/order';
import { rememberItem, type HouseholdContext } from '@/shared/catalog/repository';
import type { ItemRow } from '@/shared/catalog/tables';
import type { HomebaseDB } from '@/shared/db/database';
import { createRow, putRow, restoreRow, softDeleteRow, updateRow } from '@/shared/db/repository';
import { applyImageDraft, type ImageChange } from '@/shared/files/store';
import type { ImageDraft } from '@/shared/files/types';
import { HOMEBASE_ID_NAMESPACE } from '@/shared/household/ids';
import { t, type TextKey } from '@/shared/i18n';
import { BOOTSTRAP_UPDATED_AT } from '@/shared/sync/time';
import type { SyncRow } from '@/shared/sync/types';
import { localToday, suggestedExpiry } from './expiry';
import { unitBase } from '@/shared/catalog/units';
import { LOCATION_NAME_MAX, STOCK_NOTE_MAX, type LocationRow, type StockOutcome, type StockRow } from './tables';

/**
 * Datenzugriff des Vorrats (Phase 4a). Alles läuft lokal über das Basis-Repository (Outbox → Sync).
 * Die Oberfläche ruft nur diese Funktionen auf, nie Dexie direkt zum Schreiben.
 */

// ------------------------------------------------------------------------------------------------ Lagerorte

export type LocationPreset = { key: string; name: TextKey; icon: string };

/** Vorlagen (Entscheidung mit dem Nutzer, 2026-12-16) */
export const LOCATION_PRESETS: readonly LocationPreset[] = [
  { key: 'kuehlschrank', name: 'pantry.location.preset.fridge', icon: 'fridge' },
  { key: 'gefrierschrank', name: 'pantry.location.preset.freezer', icon: 'freezer' },
  { key: 'vorratsschrank', name: 'pantry.location.preset.cupboard', icon: 'cupboard' },
  { key: 'keller', name: 'pantry.location.preset.cellar', icon: 'cellar' },
];

/** Feste ID einer Lagerort-Vorlage (UUID v5 aus Haushalt + Schlüssel), wie bei den Kategorien */
export function presetLocationId(householdId: string, key: string): string {
  return v5(`${householdId.toLowerCase()}:location:${key}`, HOMEBASE_ID_NAMESPACE);
}

/**
 * Erster Besuch im Vorrat: Lagerort-Vorlagen anlegen, nur wenn der Haushalt noch nie Lagerorte hatte
 * (auch keine gelöschten). Feste IDs + sehr alte Änderungszeit: zwei Geräte erzeugen identische Zeilen,
 * echte Änderungen gewinnen.
 */
export async function ensurePantryDefaults(db: HomebaseDB, ctx: HouseholdContext, now = new Date()): Promise<boolean> {
  const existing = await db.rows('storage_locations').where('household_id').equals(ctx.householdId).count();
  if (existing > 0) return false;
  for (const row of locationPresetRows(ctx, now)) await putRow(db, 'storage_locations', row);
  return true;
}

/** Die Vorlagen als fertige Zeilen (auch für den Import in einen noch leeren Haushalt) */
export function locationPresetRows(ctx: HouseholdContext, now: Date): SyncRow[] {
  return LOCATION_PRESETS.map((preset, index) => ({
    id: presetLocationId(ctx.householdId, preset.key),
    household_id: ctx.householdId,
    name: t(preset.name),
    sort_order: (index + 1) * SORT_STEP,
    icon: preset.icon,
    created_by: ctx.userId,
    created_at: now.toISOString(),
    updated_at: BOOTSTRAP_UPDATED_AT,
    deleted_at: null,
  }));
}

async function householdLocations(db: HomebaseDB, householdId: string): Promise<LocationRow[]> {
  return (await db.rows('storage_locations').where('household_id').equals(householdId).toArray()) as LocationRow[];
}

/** Nicht gelöschte Lagerorte in ihrer Reihenfolge */
export function activeLocations(rows: readonly LocationRow[]): LocationRow[] {
  return rows
    .filter((l) => !l.deleted_at)
    .sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name, 'de'));
}

export function cleanLocationName(name: string): string {
  return name.replace(/\s+/g, ' ').trim().slice(0, LOCATION_NAME_MAX);
}

export async function createLocation(db: HomebaseDB, ctx: HouseholdContext, name: string, now = new Date()) {
  const all = await householdLocations(db, ctx.householdId);
  const sortOrder = all.reduce((max, l) => Math.max(max, l.sort_order), 0) + SORT_STEP;
  return (await createRow(
    db,
    'storage_locations',
    { name: cleanLocationName(name), sort_order: sortOrder, icon: null },
    ctx,
    now,
  )) as LocationRow;
}

export function renameLocation(db: HomebaseDB, id: string, name: string, now = new Date()) {
  return updateRow(db, 'storage_locations', id, { name: cleanLocationName(name) }, now);
}

/**
 * Lagerort aus dem Dialog speichern (neu oder umbenennen) und das Gesamtbild setzen (4d, Ordner „vorrat“,
 * mit Aufnahmezeitpunkt). Rückgabe: der Lagerort und die Bild-Änderung (für „Rückgängig“).
 */
export async function saveLocation(
  db: HomebaseDB,
  ctx: HouseholdContext,
  existing: LocationRow | null,
  name: string,
  image: ImageDraft,
  now = new Date(),
): Promise<{ location: LocationRow; imageChange: ImageChange | null }> {
  let location: LocationRow;
  if (existing) {
    await renameLocation(db, existing.id, name, now);
    location = { ...existing, name: cleanLocationName(name) };
  } else {
    location = await createLocation(db, ctx, name, now);
  }
  const imageChange = await applyImageDraft(
    db,
    { table: 'storage_locations', id: location.id, householdId: ctx.householdId, folder: 'vorrat', stampColumn: 'image_taken_at' },
    image,
    now,
  );
  return { location, imageChange };
}

/** Löschen: Posten bleiben unverändert und erscheinen unter „Ohne Lagerort“ (nichts wird umgeschrieben) */
export function deleteLocation(db: HomebaseDB, id: string, now = new Date()) {
  return softDeleteRow(db, 'storage_locations', id, now);
}

export function restoreLocation(db: HomebaseDB, id: string, now = new Date()) {
  return restoreRow(db, 'storage_locations', id, now);
}

export async function reorderLocations(db: HomebaseDB, householdId: string, shownNewOrder: readonly string[], now = new Date()) {
  const all = activeLocations(await householdLocations(db, householdId));
  const byId = new Map(all.map((l) => [l.id, l]));
  const ordered = reorderWithSlots(
    all.map((l) => l.id),
    shownNewOrder,
  );
  for (const [index, id] of ordered.entries()) {
    const place = (index + 1) * SORT_STEP;
    if (byId.get(id)?.sort_order !== place) await updateRow(db, 'storage_locations', id, { sort_order: place }, now);
  }
}

// ------------------------------------------------------------------------------------------------ Posten

/**
 * Lagerort für einen neuen Posten, wenn keiner gewählt ist: der Ort des zuletzt angelegten Postens desselben
 * Artikels (auch eines aufgebrauchten), sofern es diesen Ort noch gibt. Sonst ohne Lagerort.
 */
export async function lastLocationFor(db: HomebaseDB, householdId: string, itemId: string): Promise<string | null> {
  const rows = (await db.rows('pantry_stock').where('item_id').equals(itemId).toArray()) as StockRow[];
  const latest = rows
    .filter((r) => r.household_id === householdId && r.location_id)
    .sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
  if (!latest?.location_id) return null;
  const location = (await db.rows('storage_locations').get(latest.location_id)) as LocationRow | undefined;
  return location && !location.deleted_at ? location.id : null;
}

export type AddStockResult = { stock: StockRow; item: ItemRow };

/**
 * Posten anlegen (Schnelleingabe „2 l Milch“ oder ein Vorschlag). Jeder Aufruf ist ein eigener Posten,
 * auch wenn der Artikel schon im Vorrat liegt (Entscheidung „Posten statt Gesamtzahl“).
 * `locationId`: gewählter Lagerort; `undefined` = automatisch (zuletzt benutzter Ort dieses Artikels).
 * Seit 4d: „Im Vorrat seit“ = heute; hat der Artikel eine Haltbarkeit, wird das Ablaufdatum vorgeschlagen.
 */
export async function addStock(
  db: HomebaseDB,
  ctx: HouseholdContext,
  input: QuickInput,
  locationId?: string | null,
  now = new Date(),
): Promise<AddStockResult | null> {
  if (!input.name.trim()) return null;
  const item = await rememberItem(db, ctx, { name: input.name }, now);
  const location = locationId === undefined ? await lastLocationFor(db, ctx.householdId, item.id) : locationId;
  const today = localToday(now);
  const stock = (await createRow(
    db,
    'pantry_stock',
    {
      item_id: item.id,
      location_id: location,
      quantity: input.quantity,
      unit: input.unit,
      expires_on: suggestedExpiry(today, item.shelf_life_days),
      note: null,
      outcome: null,
      stored_on: today,
    },
    ctx,
    now,
  )) as StockRow;
  return { stock, item };
}

export type StockPatch = Partial<Pick<StockRow, 'quantity' | 'unit' | 'location_id' | 'expires_on' | 'note' | 'stored_on'>>;

export function updateStock(db: HomebaseDB, id: string, patch: StockPatch, now = new Date()) {
  const clean: StockPatch = { ...patch };
  if (clean.note !== undefined) clean.note = clean.note?.trim().slice(0, STOCK_NOTE_MAX) || null;
  return updateRow(db, 'pantry_stock', id, clean, now);
}

/**
 * „Aufgebraucht“ oder „Weggeworfen“ (4d): Posten löschen (Soft Delete) und merken, wie er gegangen ist.
 * „Rückgängig“ über restoreStock (leert beides wieder).
 */
export function markUsedUp(db: HomebaseDB, id: string, now = new Date(), outcome: StockOutcome = 'aufgebraucht') {
  return updateRow(db, 'pantry_stock', id, { deleted_at: now.toISOString(), outcome }, now);
}

export function markThrownAway(db: HomebaseDB, id: string, now = new Date()) {
  return markUsedUp(db, id, now, 'weggeworfen');
}

/** Einheiten, bei denen „−1“ keinen Sinn ergibt (500 g → 499 g) */
const NO_STEP_UNITS = new Set(['g', 'ml']);

/** Gibt es an der Zeile ein „−1“? Nur bei einer Menge von mindestens 1 in einer zählbaren Einheit. */
export function canTakeOne(stock: Pick<StockRow, 'quantity' | 'unit'>): boolean {
  return stock.quantity != null && stock.quantity >= 1 && !NO_STEP_UNITS.has(stock.unit ?? '');
}

/** rest: was nach dem Abziehen übrig ist (in der Einheit des Postens; 0 bei „usedUp“) */
export type TakeResult = { status: 'decreased' | 'usedUp'; previous: StockRow; rest?: number };

/** „−1“: Menge um 1 senken; bei 1 (oder weniger) ist der Posten aufgebraucht */
export async function takeOne(db: HomebaseDB, id: string, now = new Date()): Promise<TakeResult | null> {
  const previous = (await db.rows('pantry_stock').get(id)) as StockRow | undefined;
  if (!previous || previous.deleted_at || !canTakeOne(previous)) return null;
  const rest = Math.round((previous.quantity! - 1) * 1000) / 1000;
  if (rest <= 0) {
    await markUsedUp(db, id, now);
    return { status: 'usedUp', previous };
  }
  await updateRow(db, 'pantry_stock', id, { quantity: rest }, now);
  return { status: 'decreased', previous };
}

/** „Rückgängig“ nach „−1“, „Aufgebraucht“ oder „Weggeworfen“: Menge und Zustand von vorher */
export function restoreStock(db: HomebaseDB, previous: Pick<StockRow, 'id' | 'quantity'>, now = new Date()) {
  return updateRow(db, 'pantry_stock', previous.id, { quantity: previous.quantity, deleted_at: null, outcome: null }, now);
}

// ------------------------------------------------------------------------------------------------ Teilmengen, Auswahl (4c)

/** Lässt sich von diesem Posten eine Menge in dieser Einheit abziehen? (gleiche Art: g↔kg, ml↔l, sonst gleiche Einheit) */
export function canSubtract(stock: Pick<StockRow, 'quantity' | 'unit'>, unit: string | null): boolean {
  return stock.quantity != null && unitBase(stock.unit).dim === unitBase(unit).dim;
}

/** Was nach dem Abziehen übrig bleibt, in der Einheit des Postens (auf 3 Stellen gerundet); null = passt nicht */
export function restAfter(stock: Pick<StockRow, 'quantity' | 'unit'>, amount: number, unit: string | null): number | null {
  if (!(amount > 0) || !canSubtract(stock, unit)) return null;
  const inStockUnit = (amount * unitBase(unit).factor) / unitBase(stock.unit).factor;
  return Math.max(0, Math.round((stock.quantity! - inStockUnit) * 1000) / 1000);
}

/**
 * Teilmenge abziehen (z. B. 200 g von 1 kg → 0,8 kg). Umgerechnet wird in die Einheit des Postens. Bleibt nichts
 * übrig, ist der Posten aufgebraucht. null = passt nicht (ohne Menge, andere Einheit, Menge ≤ 0).
 */
export async function takeAmount(
  db: HomebaseDB,
  id: string,
  amount: number,
  unit: string | null,
  now = new Date(),
): Promise<TakeResult | null> {
  const previous = (await db.rows('pantry_stock').get(id)) as StockRow | undefined;
  if (!previous || previous.deleted_at) return null;
  const rest = restAfter(previous, amount, unit);
  if (rest === null) return null;
  if (rest <= 0) {
    await markUsedUp(db, id, now);
    return { status: 'usedUp', previous };
  }
  await updateRow(db, 'pantry_stock', id, { quantity: rest }, now);
  return { status: 'decreased', previous, rest };
}

/** Auswahl: mehrere Posten aufbrauchen oder wegwerfen. Rückgabe: vorherige Zeilen (für „Rückgängig“ über restoreStocks) */
export async function markUsedUpMany(
  db: HomebaseDB,
  ids: readonly string[],
  now = new Date(),
  outcome: StockOutcome = 'aufgebraucht',
): Promise<StockRow[]> {
  const previous: StockRow[] = [];
  for (const id of ids) {
    const row = (await db.rows('pantry_stock').get(id)) as StockRow | undefined;
    if (!row || row.deleted_at) continue;
    await markUsedUp(db, id, now, outcome);
    previous.push(row);
  }
  return previous;
}

export async function restoreStocks(db: HomebaseDB, previous: readonly Pick<StockRow, 'id' | 'quantity'>[], now = new Date()) {
  for (const p of previous) await restoreStock(db, p, now);
}

/** Auswahl: Lagerort mehrerer Posten ändern (null = ohne Lagerort). Rückgabe: vorherige Lagerorte */
export async function moveStocks(
  db: HomebaseDB,
  ids: readonly string[],
  locationId: string | null,
  now = new Date(),
): Promise<{ id: string; location_id: string | null }[]> {
  const previous: { id: string; location_id: string | null }[] = [];
  for (const id of ids) {
    const row = (await db.rows('pantry_stock').get(id)) as StockRow | undefined;
    if (!row || row.deleted_at || (row.location_id ?? null) === locationId) continue;
    await updateRow(db, 'pantry_stock', id, { location_id: locationId }, now);
    previous.push({ id, location_id: row.location_id ?? null });
  }
  return previous;
}

export async function restoreStockLocations(db: HomebaseDB, previous: readonly { id: string; location_id: string | null }[], now = new Date()) {
  for (const p of previous) await updateRow(db, 'pantry_stock', p.id, { location_id: p.location_id }, now);
}

// ------------------------------------------------------------------------------------------------ Angebrochen (4d)

/** Schnellknöpfe „Noch übrig“ (Wunsch 2026-12-19) */
export const LEFT_FRACTIONS = [0.75, 0.5, 0.25] as const;

/**
 * „Angebrochen, noch übrig: ½“: Der Anteil gilt für EIN angebrochenes Stück, die übrigen bleiben ganz.
 * 3 Packungen → 2,5; 1 Flasche → 0,5; 2,5 Packungen → 2,25 (das angebrochene Stück zählt nur einmal).
 */
export function quantityWithLeft(quantity: number, fraction: number): number {
  const whole = Math.max(0, Math.ceil(quantity - 1e-9) - 1);
  return Math.round((whole + fraction) * 1000) / 1000;
}

// ------------------------------------------------------------------------------------------------ Einbuchen (4b)

export type Purchase = { itemId: string; quantity: number | null; unit: string | null; locationId: string | null };

/**
 * Gekauftes nach dem Einkauf in den Vorrat legen: je Artikel ein neuer Posten mit Menge und Einheit vom
 * Einkaufseintrag. Der Artikel wird dabei nicht „benutzt“ (keine Änderung an Häufigkeit oder Vorschlägen).
 * Rückgabe: IDs der neuen Posten (für „Rückgängig“).
 */
export async function bookPurchases(db: HomebaseDB, ctx: HouseholdContext, purchases: readonly Purchase[], now = new Date()): Promise<string[]> {
  const ids: string[] = [];
  const today = localToday(now);
  for (const p of purchases) {
    const item = (await db.rows('items').get(p.itemId)) as ItemRow | undefined;
    const row = (await createRow(
      db,
      'pantry_stock',
      {
        item_id: p.itemId,
        location_id: p.locationId,
        quantity: p.quantity,
        unit: p.unit && p.unit !== 'Stück' ? p.unit : null,
        expires_on: suggestedExpiry(today, item?.shelf_life_days),
        note: null,
        outcome: null,
        stored_on: today,
      },
      ctx,
      now,
    )) as StockRow;
    ids.push(row.id);
  }
  return ids;
}

/** „Rückgängig“ nach dem Einbuchen */
export async function unbookPurchases(db: HomebaseDB, stockIds: readonly string[], now = new Date()) {
  for (const id of stockIds) await softDeleteRow(db, 'pantry_stock', id, now);
}

/**
 * Vorauswahl beim Einbuchen (Entscheidung D): Artikel, die schon einmal im Vorrat waren (auch aufgebraucht)
 * oder einen Mindestbestand haben.
 */
export async function knownPantryItemIds(db: HomebaseDB, householdId: string): Promise<Set<string>> {
  const stock = (await db.rows('pantry_stock').where('household_id').equals(householdId).toArray()) as StockRow[];
  const minimums = (await db.rows('pantry_minimums').where('household_id').equals(householdId).toArray()) as unknown as { item_id: string; deleted_at: string | null }[];
  return new Set([...stock.map((s) => s.item_id), ...minimums.filter((m) => !m.deleted_at).map((m) => m.item_id)]);
}
