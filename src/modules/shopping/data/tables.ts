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
export const PRIORITY_NAME_MAX = 30;

/** Farbnamen einer Priorität (feste Liste wie in der Datenbank; Design-Farben: src/styles/tokens.css --prio-…) */
export const PRIORITY_COLORS = ['rot', 'orange', 'gelb', 'gruen', 'blau', 'lila', 'grau'] as const;
export type PriorityColor = (typeof PRIORITY_COLORS)[number];

/** Prioritäten (Migration 0006): eigene Stufen des Haushalts, Vorlagen Dringend/Normal/Optional */
export const prioritySchema = z.looseObject({
  ...base,
  name: z.string().min(1).max(PRIORITY_NAME_MAX),
  sort_order: z.number().int(),
  color: z.enum(PRIORITY_COLORS),
  icon: z.string().max(40).nullable(),
});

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
  // ab 0006 (ältere lokale Zeilen haben das Feld evtl. noch nicht → optional); leer = „Normal“
  priority_id: z.uuid().nullable().optional(),
});

export type ShoppingListRow = z.infer<typeof shoppingListSchema>;
export type ShoppingEntryRow = z.infer<typeof shoppingEntrySchema>;
export type PriorityRow = z.infer<typeof prioritySchema>;

export const shoppingTables: SyncTableConfig[] = [
  {
    name: 'shopping_lists',
    schema: shoppingListSchema as z.ZodType<SyncRow>,
    scope: 'household',
    indexes: ['household_id'],
  },
  {
    name: 'shopping_priorities',
    schema: prioritySchema as z.ZodType<SyncRow>,
    scope: 'household',
    indexes: ['household_id'],
  },
  {
    name: 'shopping_list_entries',
    schema: shoppingEntrySchema as z.ZodType<SyncRow>,
    scope: 'household',
    indexes: ['household_id', 'list_id'],
    references: {
      list_id: 'shopping_lists',
      item_id: 'items',
      category_id: 'categories',
      store_id: 'stores',
      priority_id: 'shopping_priorities',
    },
  },
];
