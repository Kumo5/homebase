/**
 * Öffentliche Schnittstelle des Vorrats für andere Module (Regel: Module importieren voneinander nur api.ts).
 * Erster Nutzer: Einkauf (Phase 4b) – nach „Einkauf abschließen“ das Einbuchen anbieten.
 */

import type { HomebaseDB } from '@/shared/db/database';
import { expiryState } from './data/expiry';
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
