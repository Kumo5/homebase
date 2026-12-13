import type { TextKey } from '@/shared/i18n';

/**
 * Vorbelegte Kategorien in typischer Supermarkt-Reihenfolge. Sie werden beim ersten Öffnen des
 * Einkaufs mit festen IDs angelegt (presetCategoryId) und lassen sich ab Phase 3b umbenennen und sortieren.
 * `icon` ist der Name eines lucide-Symbols (Zuordnung in src/shared/catalog/icons.ts).
 */
export type CategoryPreset = { key: string; name: TextKey; icon: string };

export const CATEGORY_PRESETS: readonly CategoryPreset[] = [
  { key: 'obst-gemuese', name: 'catalog.category.obst-gemuese', icon: 'apple' },
  { key: 'brot', name: 'catalog.category.brot', icon: 'croissant' },
  { key: 'milch', name: 'catalog.category.milch', icon: 'milk' },
  { key: 'fleisch-fisch', name: 'catalog.category.fleisch-fisch', icon: 'drumstick' },
  { key: 'tiefkuehl', name: 'catalog.category.tiefkuehl', icon: 'snowflake' },
  { key: 'vorrat', name: 'catalog.category.vorrat', icon: 'wheat' },
  { key: 'fruehstueck', name: 'catalog.category.fruehstueck', icon: 'coffee' },
  { key: 'suesses', name: 'catalog.category.suesses', icon: 'candy' },
  { key: 'getraenke', name: 'catalog.category.getraenke', icon: 'cup-soda' },
  { key: 'drogerie', name: 'catalog.category.drogerie', icon: 'spray-can' },
  { key: 'haushalt', name: 'catalog.category.haushalt', icon: 'sparkles' },
  { key: 'sonstiges', name: 'catalog.category.sonstiges', icon: 'package' },
];
