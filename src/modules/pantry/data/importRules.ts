import { formatQuantity } from '@/shared/catalog/units';
import { atEnd, byName, icon, imagePhoto, pastTime, quantity, text, textOrNull } from '@/shared/import/read';
import { Blocked, type ImportRules } from '@/shared/import/types';
import { isDayBetween, MIN_DAY } from '@/shared/lib/days';
import { localDateOf } from './expiry';
import { minimumId } from './minimums';
import { locationPresetRows } from './repository';
import { LOCATION_NAME_MAX, STOCK_NOTE_MAX } from './tables';

/** Wie in der Datenbank: vor dem Jahr 2200 */
const isStockDay = (value: unknown): value is string => isDayBetween(value, MIN_DAY, '2199-12-31');
const day = (value: unknown): string | null => {
  if (value === null || value === undefined) return null;
  if (!isStockDay(value)) throw new Blocked('broken');
  return value;
};

const withAmount = (content: Record<string, unknown>, nameOf: (table: string, id: unknown) => string): string => {
  const amount = formatQuantity(content.quantity as number | null, content.unit as string | null);
  const name = nameOf('items', content.item_id);
  return amount ? `${name}, ${amount}` : name;
};

/** Import des Vorrats. Schreibt nur Zeilen: Auf der Einkaufsliste landet dadurch nichts. */
export const importRules: ImportRules = {
  storage_locations: {
    area: 'module.pantry',
    one: 'import.table.location',
    many: 'import.table.locations',
    read: (row) => ({ name: text(row.name, LOCATION_NAME_MAX), icon: icon(row.icon), sort_order: 0, image_path: null, image_taken_at: null }),
    sameName: byName,
    place: atEnd,
    seed: locationPresetRows,
    photos: imagePhoto('vorrat', 'image_taken_at'),
  },
  pantry_stock: {
    area: 'module.pantry',
    one: 'import.table.stock',
    many: 'import.table.stocks',
    needs: 'item_id',
    read(row, ctx) {
      const since = pastTime(row.created_at, ctx.now);
      return {
        item_id: row.item_id,
        location_id: row.location_id ?? null,
        quantity: quantity(row.quantity),
        unit: textOrNull(row.unit, 20),
        expires_on: day(row.expires_on),
        note: textOrNull(row.note, STOCK_NOTE_MAX),
        outcome: null,
        // „Im Vorrat seit“ bleibt: Sonst zählte der Tag des Imports
        stored_on: day(row.stored_on) ?? (since && isStockDay(localDateOf(since)) ? localDateOf(since) : null),
      };
    },
    title: withAmount,
  },
  pantry_minimums: {
    area: 'module.pantry',
    one: 'import.table.minimum',
    many: 'import.table.minimums',
    needs: 'item_id',
    read(row) {
      const amount = quantity(row.quantity);
      if (amount === null) throw new Blocked('broken');
      return { item_id: row.item_id, quantity: amount, unit: textOrNull(row.unit, 20), target_list_id: row.target_list_id ?? null };
    },
    title: withAmount,
    fixedId: (refs, householdId) => minimumId(householdId, String(refs.item_id)),
    revive: ({ quantity: amount, unit, target_list_id }) => ({ quantity: amount, unit, target_list_id }),
  },
};
