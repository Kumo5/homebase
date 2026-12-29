import { nameKey } from '@/shared/catalog/names';
import { imagePhoto, quantity, text, textOrNull } from '@/shared/import/read';
import { Blocked, type ImportRules } from '@/shared/import/types';
import { INGREDIENT_NOTE_MAX, INSTRUCTIONS_MAX, MINUTES_MAX, SECTION_MAX, SERVINGS_MAX, TITLE_MAX } from './tables';
import { cleanTags, cleanUrl } from './text';

const whole = (value: unknown, max: number): number | null => (typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= max ? value : null);

/**
 * Import der Rezepte. Vorgemerktes kommt bewusst nicht mit: Es würde den Bedarf im Ziel verändern, obwohl das Gericht aus der
 * Datei längst gekocht sein kann.
 */
export const importRules: ImportRules = {
  recipes: {
    area: 'module.recipes',
    one: 'import.table.recipe',
    many: 'import.table.recipes',
    read(row) {
      const servings = whole(row.servings, SERVINGS_MAX);
      if (!servings) throw new Blocked('broken');
      const tags = Array.isArray(row.tags) ? row.tags.filter((tag): tag is string => typeof tag === 'string') : [];
      return {
        title: text(row.title, TITLE_MAX),
        servings,
        minutes: whole(row.minutes, MINUTES_MAX),
        instructions: textOrNull(row.instructions, INSTRUCTIONS_MAX) ?? '',
        source_url: typeof row.source_url === 'string' ? cleanUrl(row.source_url) : null,
        tags: cleanTags(tags),
        image_path: null,
      };
    },
    alike: (row) => nameKey(String(row.title ?? '')),
    photos: imagePhoto('rezepte'),
  },
  recipe_ingredients: {
    area: 'module.recipes',
    one: 'import.table.ingredient',
    many: 'import.table.ingredients',
    needs: 'item_id',
    follows: 'recipe_id',
    onlyWithParent: true,
    read: (row) => ({
      recipe_id: row.recipe_id,
      item_id: row.item_id,
      quantity: quantity(row.quantity),
      unit: textOrNull(row.unit, 20),
      note: textOrNull(row.note, INGREDIENT_NOTE_MAX),
      section: textOrNull(row.section, SECTION_MAX),
      sort_order: typeof row.sort_order === 'number' && Number.isInteger(row.sort_order) ? row.sort_order : 0,
    }),
    title: (content, nameOf) => nameOf('items', content.item_id),
  },
};
