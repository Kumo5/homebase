import { v5 } from 'uuid';
import { resolveMergedItem, type HouseholdContext } from '@/shared/catalog/repository';
import type { ItemRow } from '@/shared/catalog/tables';
import { formatQuantity } from '@/shared/catalog/units';
import type { HomebaseDB } from '@/shared/db/database';
import { createRow, softDeleteRow, updateRow } from '@/shared/db/repository';
import { HOMEBASE_ID_NAMESPACE } from '@/shared/household/ids';
import { putOnList, undoPutOnList, type ListAmount, type PutOnListResult } from '@/modules/shopping/api';
import type { MinimumRow, StockRow } from './tables';

/**
 * Mindestbestand (Phase 4b). Entscheidungen mit dem Nutzer (2026-12-16/17):
 * - g↔kg und ml↔l werden umgerechnet, andere Einheiten zählen nur bei gleicher Einheit.
 * - Posten ohne Menge zählen als 1 Stück (Entscheidung C); bei g/kg/ml/l zählen sie nicht mit.
 * - Auf die Liste kommt ein Artikel nur in dem Moment, in dem der Bestand durch eine eigene Aktion UNTER den
 *   Mindestbestand fällt (Entscheidung A). Der Abgleich mit anderen Geräten löst nichts aus.
 * - Menge (4c, 2026-12-19): bei zählbaren Einheiten die fehlende Menge (aufgerundet), bei g/kg/ml/l ohne Menge (B).
 */

/** Feste ID: zwei Geräte, die offline für denselben Artikel einen Mindestbestand setzen, treffen dieselbe Zeile */
export function minimumId(householdId: string, itemId: string): string {
  return v5(`${householdId.toLowerCase()}:minimum:${itemId.toLowerCase()}`, HOMEBASE_ID_NAMESPACE);
}

// ------------------------------------------------------------------------------------------------ Umrechnung

/** Art einer Menge: Gewicht, Volumen, Stück oder eine andere Einheit (zählt nur mit sich selbst) */
type Dimension = 'mass' | 'volume' | 'count' | `unit:${string}`;

/** Einheit → Art und Faktor zur Grundeinheit (g bzw. ml; Stück = 1) */
export function unitBase(unit: string | null | undefined): { dim: Dimension; factor: number } {
  switch (unit ?? '') {
    case 'g':
      return { dim: 'mass', factor: 1 };
    case 'kg':
      return { dim: 'mass', factor: 1000 };
    case 'ml':
      return { dim: 'volume', factor: 1 };
    case 'l':
      return { dim: 'volume', factor: 1000 };
    case '':
    case 'Stück':
      return { dim: 'count', factor: 1 };
    default:
      return { dim: `unit:${unit}`, factor: 1 };
  }
}

/** Wie viel von den Posten zählt gegen den Mindestbestand, in der Einheit des Mindestbestands */
export function countedAmount(stock: readonly Pick<StockRow, 'quantity' | 'unit' | 'deleted_at'>[], minimum: Pick<MinimumRow, 'unit'>): number {
  const target = unitBase(minimum.unit);
  let base = 0;
  for (const s of stock) {
    if (s.deleted_at) continue;
    if (s.quantity == null) {
      // Entscheidung C: „vorhanden“ ohne Menge = 1 Stück; bei Gewicht/Volumen/anderen Einheiten zählt er nicht
      if (target.dim === 'count') base += 1;
      continue;
    }
    const own = unitBase(s.unit);
    if (own.dim === target.dim) base += s.quantity * own.factor;
  }
  return Math.round((base / target.factor) * 1000) / 1000;
}

export function isBelow(stock: readonly Pick<StockRow, 'quantity' | 'unit' | 'deleted_at'>[], minimum: Pick<MinimumRow, 'quantity' | 'unit' | 'deleted_at'> | null | undefined): boolean {
  if (!minimum || minimum.deleted_at) return false;
  return countedAmount(stock, minimum) < minimum.quantity;
}

/** „0,5 kg von 1 kg“ (für das Bearbeiten-Blatt und den Filter „Nachkaufen“) */
export function amountText(stock: readonly Pick<StockRow, 'quantity' | 'unit' | 'deleted_at'>[], minimum: Pick<MinimumRow, 'quantity' | 'unit'>): { have: string; need: string } {
  const have = countedAmount(stock, minimum);
  return {
    have: formatQuantity(have, minimum.unit) || String(have).replace('.', ','),
    need: formatQuantity(minimum.quantity, minimum.unit) || String(minimum.quantity).replace('.', ','),
  };
}

/**
 * Einheit für einen neuen Mindestbestand (Entscheidung C): die der vorhandenen Posten, damit Posten und
 * Mindestbestand zusammenpassen. Bei Gewicht/Volumen die größere Einheit (kg, l), weil man so denkt.
 */
export function suggestedUnit(stock: readonly Pick<StockRow, 'unit' | 'deleted_at' | 'created_at'>[]): string | null {
  const latest = [...stock].filter((s) => !s.deleted_at).sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
  const unit = latest?.unit ?? null;
  if (unit === 'g') return 'kg';
  if (unit === 'ml') return 'l';
  return unit === 'Stück' ? null : unit;
}

// ------------------------------------------------------------------------------------------------ Lesen/Schreiben

/**
 * Posten eines Artikels im Haushalt. Auch Posten, die noch am alten (umbenannten) Artikel hängen, zählen mit,
 * bevor die Reparatur sie umgehängt hat.
 */
async function stockOfItem(db: HomebaseDB, householdId: string, itemId: string): Promise<StockRow[]> {
  const stock = (await db.rows('pantry_stock').where('household_id').equals(householdId).toArray()) as StockRow[];
  if (!stock.some((s) => s.item_id !== itemId)) return stock.filter((s) => s.item_id === itemId);
  const items = (await db.rows('items').where('household_id').equals(householdId).toArray()) as ItemRow[];
  const byId = new Map(items.map((i) => [i.id, i]));
  return stock.filter((s) => s.item_id === itemId || resolveMergedItem(s.item_id, byId) === itemId);
}

export async function minimumFor(db: HomebaseDB, householdId: string, itemId: string): Promise<MinimumRow | null> {
  const row = (await db.rows('pantry_minimums').get(minimumId(householdId, itemId))) as MinimumRow | undefined;
  return row && !row.deleted_at && row.household_id === householdId ? row : null;
}

export type MinimumInput = { quantity: number; unit: string | null; targetListId: string | null };

/** Mindestbestand setzen oder ändern (auch einen früher entfernten wiederbeleben: gleiche feste ID) */
export async function setMinimum(db: HomebaseDB, ctx: HouseholdContext, itemId: string, input: MinimumInput, now = new Date()) {
  const id = minimumId(ctx.householdId, itemId);
  const data = {
    quantity: input.quantity,
    unit: input.unit && input.unit !== 'Stück' ? input.unit : null,
    target_list_id: input.targetListId,
  };
  const existing = (await db.rows('pantry_minimums').get(id)) as MinimumRow | undefined;
  if (existing) return (await updateRow(db, 'pantry_minimums', id, { ...data, deleted_at: null }, now)) as MinimumRow;
  return (await createRow(db, 'pantry_minimums', { id, item_id: itemId, ...data }, ctx, now)) as MinimumRow;
}

export function removeMinimum(db: HomebaseDB, householdId: string, itemId: string, now = new Date()) {
  return softDeleteRow(db, 'pantry_minimums', minimumId(householdId, itemId), now);
}

// ------------------------------------------------------------------------------------------------ Unterschreiten

export type RestockAddition = PutOnListResult & { itemName: string };

/** Zählbar = alles außer Gewicht und Volumen (Stück, Packung, Dose, auch eigene Einheiten) */
export function isCountable(unit: string | null | undefined): boolean {
  const dim = unitBase(unit).dim;
  return dim !== 'mass' && dim !== 'volume';
}

/**
 * Fehlende Menge bis zum Mindestbestand (Wunsch des Nutzers, 2026-12-19): Mindestbestand − Vorrat in der Einheit des
 * Mindestbestands, aufgerundet (1,5 → 2). Nur bei zählbaren Einheiten; bei g/kg/ml/l null (dann ohne Menge).
 * Nichts fehlt → null.
 */
export function missingAmount(
  stock: readonly Pick<StockRow, 'quantity' | 'unit' | 'deleted_at'>[],
  minimum: Pick<MinimumRow, 'quantity' | 'unit' | 'deleted_at'> | null | undefined,
): { quantity: number; unit: string | null } | null {
  if (!minimum || minimum.deleted_at || !isCountable(minimum.unit)) return null;
  const missing = minimum.quantity - countedAmount(stock, minimum);
  if (missing <= 0) return null;
  // kleine Rundungsreste (0,1 + 0,2) nicht zu einem ganzen Stück mehr machen
  return { quantity: Math.ceil(missing - 1e-9), unit: minimum.unit && minimum.unit !== 'Stück' ? minimum.unit : null };
}

/** Zustand eines Artikels vor einer Aktion */
export type BelowState = { below: boolean; missing: number };

/** Zustand vor einer Aktion: Welche der Artikel liegen schon unter dem Mindestbestand, und wie viel fehlt? */
export async function belowSnapshot(db: HomebaseDB, householdId: string, itemIds: Iterable<string>): Promise<Map<string, BelowState>> {
  const result = new Map<string, BelowState>();
  for (const itemId of new Set(itemIds)) {
    const minimum = await minimumFor(db, householdId, itemId);
    const stock = await stockOfItem(db, householdId, itemId);
    result.set(itemId, { below: isBelow(stock, minimum), missing: missingAmount(stock, minimum)?.quantity ?? 0 });
  }
  return result;
}

/**
 * Nach einer eigenen Aktion (Entscheidung A, 4b; Menge seit 4c):
 * - Artikel, die jetzt UNTER den Mindestbestand gefallen sind (vorher nicht), kommen auf ihre Ziel-Liste (gelöschte
 *   oder leere Ziel-Liste → erste Liste), bei zählbaren Einheiten mit der fehlenden Menge, sonst ohne Menge.
 * - Lag ein Artikel schon darunter und fehlt jetzt mehr, wird nur die Menge eines offenen Eintrags erhöht
 *   (kein neuer Eintrag, wenn er inzwischen gekauft oder entfernt wurde).
 * Steht der Artikel schon offen dort, wird die Menge höchstens erhöht, nie verringert; nie doppelt.
 * Rückgabe: was eingetragen oder erhöht wurde (für die Meldung mit „Rückgängig“).
 */
export async function addFallenBelow(
  db: HomebaseDB,
  ctx: HouseholdContext,
  before: ReadonlyMap<string, BelowState>,
  now = new Date(),
): Promise<RestockAddition[]> {
  const added: RestockAddition[] = [];
  for (const [itemId, was] of before) {
    const minimum = await minimumFor(db, ctx.householdId, itemId);
    if (!minimum) continue;
    const stock = await stockOfItem(db, ctx.householdId, itemId);
    if (!isBelow(stock, minimum)) continue;
    const amount = missingAmount(stock, minimum);
    const grew = was.below && amount !== null && amount.quantity > was.missing;
    if (was.below && !grew) continue;
    const item = (await db.rows('items').get(itemId)) as ItemRow | undefined;
    // Vergessene Artikel nicht still wiederbeleben (passt zum Filter „Nachkaufen“, der sie ausblendet)
    if (!item || item.deleted_at) continue;
    const result = await putOnList(db, ctx, item.name, minimum.target_list_id, now, { amount, onlyRaise: was.below });
    if (result && result.status !== 'exists') added.push({ ...result, itemName: item.name });
  }
  return added;
}

/** Eine Aktion im Vorrat ausführen und danach prüfen, ob dadurch etwas unter den Mindestbestand gefallen ist */
export async function withRestockCheck<T>(
  db: HomebaseDB,
  ctx: HouseholdContext,
  itemIds: Iterable<string>,
  action: () => Promise<T>,
  now = new Date(),
): Promise<{ result: T; added: RestockAddition[] }> {
  const before = await belowSnapshot(db, ctx.householdId, itemIds);
  const result = await action();
  const added = await addFallenBelow(db, ctx, before, now);
  return { result, added };
}

/** „Rückgängig“ für automatisch eingetragene oder erhöhte Artikel (in umgekehrter Reihenfolge) */
export async function undoRestockAdditions(db: HomebaseDB, added: readonly RestockAddition[], now = new Date()) {
  for (const a of [...added].reverse()) await undoPutOnList(db, a, now);
}

/** Vorschlag für das Fenster „Nachkaufen“: fehlende Menge zum Mindestbestand (sonst nichts) */
export async function suggestedRestockAmount(db: HomebaseDB, householdId: string, itemId: string) {
  const minimum = await minimumFor(db, householdId, itemId);
  return missingAmount(await stockOfItem(db, householdId, itemId), minimum);
}

/**
 * „Nachkaufen“ (Knopf und Auswahlmodus) auf eine gewählte Liste. Ein Artikel: die Menge aus dem Fenster (null = ohne
 * Menge). Mehrere: jeder mit seiner fehlenden Menge zum Mindestbestand (sonst ohne Menge). Steht ein Artikel schon
 * offen dort, wird die Menge höchstens erhöht.
 */
export async function buyAgainItems(
  db: HomebaseDB,
  ctx: HouseholdContext,
  items: readonly { itemId: string; name: string }[],
  listId: string | null,
  amount: ListAmount | null,
  now = new Date(),
): Promise<{ changed: RestockAddition[]; unchanged: RestockAddition[] }> {
  const changed: RestockAddition[] = [];
  const unchanged: RestockAddition[] = [];
  for (const item of items) {
    const wanted = items.length === 1 ? amount : await suggestedRestockAmount(db, ctx.householdId, item.itemId);
    const result = await putOnList(db, ctx, item.name, listId, now, { amount: wanted });
    if (!result) continue;
    (result.status === 'exists' ? unchanged : changed).push({ ...result, itemName: item.name });
  }
  return { changed, unchanged };
}

// ------------------------------------------------------------------------------------------------ Umbenennen

/**
 * Mindestbestände umgezogener (umbenannter) Artikel auf den gültigen Artikel übertragen. Die ID hängt am Artikel,
 * deshalb: neue Zeile für den neuen Artikel anlegen (bzw. wiederbeleben) und die alte entfernen. Hat der neue Artikel
 * schon einen eigenen Mindestbestand, bleibt dieser stehen. Idempotent. Rückgabe: Anzahl übertragener.
 */
export async function repairMergedMinimums(db: HomebaseDB, ctx: HouseholdContext, now = new Date()): Promise<number> {
  const items = (await db.rows('items').where('household_id').equals(ctx.householdId).toArray()) as ItemRow[];
  if (!items.some((i) => i.merged_into)) return 0;
  const byId = new Map(items.map((i) => [i.id, i]));
  const minimums = (await db.rows('pantry_minimums').where('household_id').equals(ctx.householdId).toArray()) as MinimumRow[];
  let moved = 0;
  for (const m of minimums) {
    if (m.deleted_at) continue;
    const target = resolveMergedItem(m.item_id, byId);
    if (target === m.item_id || !byId.has(target)) continue;
    if (!(await minimumFor(db, ctx.householdId, target))) {
      await setMinimum(db, ctx, target, { quantity: m.quantity, unit: m.unit, targetListId: m.target_list_id }, now);
      moved++;
    }
    await softDeleteRow(db, 'pantry_minimums', m.id, now);
  }
  return moved;
}

/** Gibt es Mindestbestände an umgezogenen Artikeln? */
export function needsMinimumRepair(minimums: readonly MinimumRow[], items: readonly ItemRow[]): boolean {
  const merged = new Set(items.filter((i) => i.merged_into).map((i) => i.id));
  return merged.size > 0 && minimums.some((m) => !m.deleted_at && merged.has(m.item_id));
}
