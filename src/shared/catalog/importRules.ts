import type { ImportRules } from '@/shared/import/types';
import { atEnd, byName, icon, imagePhoto, pastTime, quantity, text, textOrNull } from '@/shared/import/read';
import { itemId, presetCategoryId } from './ids';
import { cleanName, ITEM_NAME_MAX, nameKey } from './names';
import { categoryPresetRows, CATEGORY_NAME_MAX } from './repository';

const STORE_NAME_MAX = 50;
const whole = (value: unknown, min: number, max: number): number | null =>
  typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max ? value : null;

/** Import des gemeinsamen Katalogs */
export const catalogImportRules: ImportRules = {
  categories: {
    area: 'module.shopping',
    one: 'import.table.category',
    many: 'import.table.categories',
    read: (row) => ({ name: text(row.name, CATEGORY_NAME_MAX), icon: icon(row.icon), sort_order: 0, image_path: null }),
    fixedRow: (householdId) => presetCategoryId(householdId, 'sonstiges'),
    sameName: byName,
    place: atEnd,
    seed: categoryPresetRows,
    photos: imagePhoto('einkauf'),
  },
  stores: {
    area: 'module.shopping',
    one: 'import.table.store',
    many: 'import.table.stores',
    read: (row) => ({ name: text(row.name, STORE_NAME_MAX), sort_order: 0 }),
    sameName: byName,
    place: atEnd,
  },
  items: {
    area: 'module.shopping',
    one: 'import.table.item',
    many: 'import.table.items',
    read(row, ctx) {
      const name = cleanName(text(row.name, ITEM_NAME_MAX));
      return {
        name,
        name_key: nameKey(name),
        category_id: row.category_id ?? null,
        default_store_id: row.default_store_id ?? null,
        default_quantity: quantity(row.default_quantity),
        default_unit: textOrNull(row.default_unit, 20),
        is_favorite: row.is_favorite === true,
        use_count: whole(row.use_count, 0, 1_000_000) ?? 0,
        last_used_at: pastTime(row.last_used_at, ctx.now),
        sort_order: whole(row.sort_order, 0, 1_000_000),
        shelf_life_days: whole(row.shelf_life_days, 1, 3650),
        is_staple: row.is_staple === true ? true : null,
        merged_into: null,
        merged_at: null,
        image_path: null,
      };
    },
    fixedId: (refs, householdId) => itemId(householdId, String(refs.name_key)),
    revive: () => ({ merged_into: null }),
    photos: imagePhoto('einkauf'),
    place(content, { read, isNew, exists }) {
      const rest = presetCategoryId(read.householdId, 'sonstiges');
      return {
        ...content,
        category_id: content.category_id ?? (exists('categories', rest) ? rest : null),
        // Der Platz gilt nur zwischen den Artikeln aus der Datei; in eine vorhandene Kategorie ordnen sie sich nach Namen ein
        sort_order: isNew('category_id') ? content.sort_order : null,
      };
    },
  },
};
