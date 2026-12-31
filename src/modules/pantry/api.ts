/**
 * Öffentliche Schnittstelle des Vorrats für andere Module (Regel: Module importieren voneinander nur api.ts).
 * Erster Nutzer: Einkauf (Phase 4b) – nach „Einkauf abschließen“ das Einbuchen anbieten.
 */

import type { HomebaseDB } from '@/shared/db/database';
import type { HouseholdContext } from '@/shared/catalog/repository';
import { expiryState } from './data/expiry';
import { undoRestockAdditions, withRestockCheck, type RestockAddition } from './data/minimums';
import { restoreStocks, takeAmount } from './data/repository';
import type { StockRow } from './data/tables';

export { RestockSheet, type BoughtEntry } from './components/RestockSheet';

/** Modul-ID (zum Prüfen, ob der Vorrat auf diesem Gerät ausgeblendet ist) */
export const PANTRY_MODULE_ID = 'pantry';

export type { StockRow };

/** Alles, was im Vorrat ist (Rezepte gleichen damit ab, was fehlt) */
export async function readStock(db: HomebaseDB, householdId: string): Promise<StockRow[]> {
  const rows = (await db.rows('pantry_stock').where('household_id').equals(householdId).toArray()) as StockRow[];
  return rows.filter((s) => !s.deleted_at);
}

export const isExpired = (stock: Pick<StockRow, 'expires_on'>, today: string): boolean => expiryState(stock.expires_on, today) === 'expired';

/** Läuft in den nächsten 3 Tagen ab, ist es aber noch nicht */
export const isExpiringSoon = (stock: Pick<StockRow, 'expires_on'>, today: string): boolean => expiryState(stock.expires_on, today) === 'soon';

export type StockTaken = {
  /** rest null = aufgebraucht */
  previous: (Pick<StockRow, 'id' | 'quantity'> & { rest: number | null })[];
  /** dadurch unter den Mindestbestand gefallen und auf der Einkaufsliste */
  added: RestockAddition[];
};

/** Mengen von Posten abziehen (Kochen). Wie „Abziehen“ im Vorrat, auch mit der Prüfung des Mindestbestands. Der Aufrufer sorgt für eine Transaktion. */
export async function takeStock(
  db: HomebaseDB,
  ctx: HouseholdContext,
  takes: readonly { id: string; itemId: string; quantity: number; unit: string | null }[],
  now = new Date(),
): Promise<StockTaken> {
  const { result, added } = await withRestockCheck(db, ctx, takes.map((take) => take.itemId), async () => {
    const previous: StockTaken['previous'] = [];
    for (const { id, quantity, unit } of takes) {
      const taken = await takeAmount(db, id, quantity, unit, now);
      if (taken) previous.push({ id, quantity: taken.previous.quantity, rest: taken.status === 'usedUp' ? null : (taken.rest ?? null) });
    }
    return previous;
  }, now);
  return { previous: result, added };
}

/** Was inzwischen jemand am Posten geändert hat, bleibt, wie es ist */
export async function undoTakeStock(db: HomebaseDB, { previous, added }: StockTaken, now = new Date()) {
  await undoRestockAdditions(db, added, now);
  // Rückwärts: Kam ein Posten zweimal dran, gilt sein erster Stand
  for (const { id, quantity, rest } of [...previous].reverse()) {
    const row = (await db.rows('pantry_stock').get(id)) as StockRow | undefined;
    const untouched = row && (rest === null ? row.deleted_at && row.outcome === 'aufgebraucht' : !row.deleted_at && row.quantity === rest);
    if (untouched) await restoreStocks(db, [{ id, quantity }], now);
  }
}
