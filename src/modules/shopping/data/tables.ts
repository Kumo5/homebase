import { z } from 'zod';
import type { SyncRow, SyncTableConfig } from '@/shared/sync/types';

/** Tabellen des Einkaufs (Migration 0004_einkauf). Katalog-Tabellen: src/shared/catalog/tables.ts */

const timestamp = z.string().min(1);
const base = {
  id: z.uuid(),
  household_id: z.uuid(),
  created_by: z.uuid(),
  created_at: timestamp,
  updated_at: timestamp,
  deleted_at: timestamp.nullable(),
  server_updated_at: timestamp,
};

export const LIST_NAME_MAX = 60;

export const shoppingListSchema = z.looseObject({
  ...base,
  name: z.string().min(1).max(LIST_NAME_MAX),
  sort_order: z.number().int(),
});

export const shoppingEntrySchema = z.looseObject({
  ...base,
  list_id: z.uuid(),
  item_id: z.uuid(),
  quantity: z.number().positive().nullable(),
  unit: z.string().min(1).max(20).nullable(),
  note: z.string().max(200).nullable(),
  category_id: z.uuid().nullable(),
  store_id: z.uuid().nullable(),
  checked_at: timestamp.nullable(),
  checked_by: z.uuid().nullable(),
});

export type ShoppingListRow = z.infer<typeof shoppingListSchema>;
export type ShoppingEntryRow = z.infer<typeof shoppingEntrySchema>;

export const shoppingTables: SyncTableConfig[] = [
  {
    name: 'shopping_lists',
    schema: shoppingListSchema as z.ZodType<SyncRow>,
    scope: 'household',
    indexes: ['household_id'],
  },
  {
    name: 'shopping_list_entries',
    schema: shoppingEntrySchema as z.ZodType<SyncRow>,
    scope: 'household',
    indexes: ['household_id', 'list_id'],
    references: { list_id: 'shopping_lists', item_id: 'items', category_id: 'categories', store_id: 'stores' },
  },
];
