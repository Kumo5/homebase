import { v5 } from 'uuid';
import { HOMEBASE_ID_NAMESPACE } from '@/shared/household/ids';

/**
 * Feste IDs (UUID v5) für Katalog-Daten. Gleiche Eingabe → gleiche ID auf jedem Gerät, auch offline.
 * So entstehen keine Doppeleinträge, wenn zwei Geräte dasselbe anlegen.
 */

/**
 * Bekannter Artikel: MUSS genau so gerechnet werden wie die Prüfregel `items_feste_id` in
 * supabase/migrations/0004_einkauf.sql: household_id::text || ':item:' || name_key.
 */
export function itemId(householdId: string, key: string): string {
  return v5(`${householdId.toLowerCase()}:item:${key}`, HOMEBASE_ID_NAMESPACE);
}

/** Vorbelegte Kategorie (z. B. 'obst-gemuese') */
export function presetCategoryId(householdId: string, presetKey: string): string {
  return v5(`${householdId.toLowerCase()}:category:${presetKey}`, HOMEBASE_ID_NAMESPACE);
}

/** Die erste Einkaufsliste eines Haushalts */
export function defaultListId(householdId: string): string {
  return v5(`${householdId.toLowerCase()}:list:default`, HOMEBASE_ID_NAMESPACE);
}
