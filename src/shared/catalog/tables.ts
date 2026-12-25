import { z } from 'zod';
import type { SyncRow, SyncTableConfig } from '@/shared/sync/types';

/**
 * Gemeinsame Katalog-Tabellen (Migration 0004_einkauf): Kategorien, Geschäfte, bekannte Artikel.
 * Einkauf nutzt sie heute, Vorrat und Rezepte später. Sie gehören deshalb keinem Modul, sondern
 * werden in src/app/modules.ts direkt nach dem Fundament angemeldet.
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

export const categorySchema = z.looseObject({
  ...base,
  name: z.string().min(1).max(50),
  sort_order: z.number().int(),
  icon: z.string().max(40).nullable(),
  // ab 0007: eigenes Bild statt Symbol (Pfad im Bucket homebase-files); null = Symbol
  image_path: z.string().max(200).nullable().optional(),
});

export const storeSchema = z.looseObject({
  ...base,
  name: z.string().min(1).max(50),
  sort_order: z.number().int(),
});

export const itemSchema = z.looseObject({
  ...base,
  name: z.string().min(1).max(100),
  name_key: z.string().min(1).max(100),
  category_id: z.uuid().nullable(),
  default_quantity: z.number().positive().nullable(),
  default_unit: z.string().min(1).max(20).nullable(),
  is_favorite: z.boolean(),
  use_count: z.number().int().min(0),
  last_used_at: timestamp.nullable(),
  // ab 0005 (ältere lokale Zeilen haben die Felder evtl. noch nicht → optional)
  /** Platz in der Kategorie, für alle Listen; null = nach den sortierten, alphabetisch */
  sort_order: z.number().int().nullable().optional(),
  /** Umbenannt: der Artikel ist in diesen Artikel umgezogen (und gelöscht) */
  merged_into: z.uuid().nullable().optional(),
  /** Zeitpunkt des letzten Umzugs; wer ihn kennt, darf den Artikel wiederbeleben (Trigger in 0005) */
  merged_at: timestamp.nullable().optional(),
  // ab 0006: Geschäft, das sich der Artikel merkt (neue Einträge bekommen es); null = ohne
  default_store_id: z.uuid().nullable().optional(),
  // ab 0007: Foto des Artikels (Pfad im Bucket homebase-files); null = kein Foto
  image_path: z.string().max(200).nullable().optional(),
  // ab 0010: ungefähre Haltbarkeit in Tagen (Vorrat schlägt damit das Ablaufdatum vor); null = unbekannt
  shelf_life_days: z.number().int().min(1).max(3650).nullable().optional(),
  // ab 0023: „Haben wir immer da“ (Salz, Öl): Rezepte setzen ihn nie von selbst auf die Liste; null = nein
  is_staple: z.boolean().nullable().optional(),
});

export type CategoryRow = z.infer<typeof categorySchema>;
export type StoreRow = z.infer<typeof storeSchema>;
export type ItemRow = z.infer<typeof itemSchema>;

/** Reihenfolge = Upload-Reihenfolge (Eltern vor Kindern, geprüft von checkUploadOrder). */
export const catalogTables: SyncTableConfig[] = [
  { name: 'categories', schema: categorySchema as z.ZodType<SyncRow>, scope: 'household', indexes: ['household_id'] },
  { name: 'stores', schema: storeSchema as z.ZodType<SyncRow>, scope: 'household', indexes: ['household_id'] },
  {
    name: 'items',
    schema: itemSchema as z.ZodType<SyncRow>,
    scope: 'household',
    indexes: ['household_id'],
    references: { category_id: 'categories', default_store_id: 'stores' },
  },
];
