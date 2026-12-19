import { z } from 'zod';
import type { SyncRow, SyncTableConfig } from '@/shared/sync/types';

/**
 * Tabellen des Vorrats (Migrationen 0008_vorrat, 0009_vorrat_mindestbestand, 0010_vorrat_extras). Die Artikel kommen aus dem
 * gemeinsamen Katalog (items), die Ziel-Listen aus dem Einkauf (shopping_lists).
 */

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

export const LOCATION_NAME_MAX = 50;
export const STOCK_NOTE_MAX = 200;
/** Werte von pantry_stock.outcome (Migration 0010) */
export const STOCK_OUTCOMES = ['aufgebraucht', 'weggeworfen'] as const;
export type StockOutcome = (typeof STOCK_OUTCOMES)[number];

/** Lagerorte (Kühlschrank, Gefrierschrank …), Reihenfolge frei sortierbar */
export const locationSchema = z.looseObject({
  ...base,
  name: z.string().min(1).max(LOCATION_NAME_MAX),
  sort_order: z.number().int(),
  icon: z.string().max(40).nullable(),
  // ab 0010 (ältere lokale Zeilen haben die Felder evtl. noch nicht → optional)
  /** Gesamtbild des Lagerorts (Pfad im Bucket homebase-files, Ordner „vorrat“); null = kein Bild */
  image_path: z.string().max(200).nullable().optional(),
  /** Wann das Gesamtbild aufgenommen wurde (nur mit Bild) */
  image_taken_at: timestamp.nullable().optional(),
});

/** Posten im Vorrat: ein Kauf = eine Zeile. „Aufgebraucht“ = deleted_at. */
export const stockSchema = z.looseObject({
  ...base,
  item_id: z.uuid(),
  /** leer = ohne Lagerort (auch wenn der Lagerort gelöscht wurde, zeigt die App „ohne Lagerort“) */
  location_id: z.uuid().nullable(),
  /** leer = „vorhanden“ ohne Menge */
  quantity: z.number().positive().nullable(),
  unit: z.string().min(1).max(20).nullable(),
  /** Datum ohne Uhrzeit, „2026-12-20“ */
  expires_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
  note: z.string().max(STOCK_NOTE_MAX).nullable(),
  // ab 0010 (optional wie oben)
  /** Wie der Posten den Vorrat verlassen hat (zusammen mit deleted_at); null = noch da oder alte Zeile */
  outcome: z.enum(STOCK_OUTCOMES).nullable().optional(),
  /** Seit wann im Vorrat (im Gefrier-Lagerort: „Eingefroren am“); null = Anlegedatum gilt */
  stored_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
});

/** Mindestbestand je Artikel (feste ID aus Haushalt + Artikel, siehe minimums.ts). Entfernen = deleted_at. */
export const minimumSchema = z.looseObject({
  ...base,
  item_id: z.uuid(),
  quantity: z.number().positive(),
  /** leer = Stück / ohne Einheit */
  unit: z.string().min(1).max(20).nullable(),
  /** leer oder gelöscht = erste Liste */
  target_list_id: z.uuid().nullable(),
});

export type LocationRow = z.infer<typeof locationSchema>;
export type MinimumRow = z.infer<typeof minimumSchema>;
export type StockRow = z.infer<typeof stockSchema>;

export const pantryTables: SyncTableConfig[] = [
  {
    name: 'storage_locations',
    schema: locationSchema as z.ZodType<SyncRow>,
    scope: 'household',
    indexes: ['household_id'],
  },
  {
    name: 'pantry_stock',
    schema: stockSchema as z.ZodType<SyncRow>,
    scope: 'household',
    indexes: ['household_id', 'item_id'],
    references: { item_id: 'items', location_id: 'storage_locations' },
  },
  {
    name: 'pantry_minimums',
    schema: minimumSchema as z.ZodType<SyncRow>,
    scope: 'household',
    indexes: ['household_id', 'item_id'],
    // Ziel-Liste kommt aus dem Einkauf: Der ist in src/app/modules.ts vor dem Vorrat angemeldet
    references: { item_id: 'items', target_list_id: 'shopping_lists' },
  },
];
