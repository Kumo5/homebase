import { z } from 'zod';
import { isDay } from '@/shared/lib/days';
import type { SyncRow, SyncTableConfig } from '@/shared/sync/types';

/** Tabellen der Rezepte (Migration 0023_rezepte). Alles gemeinsam im Haushalt, Zutaten zeigen auf bekannte Artikel (items). */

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

export const TITLE_MAX = 200;
export const SERVINGS_MAX = 100;
export const MINUTES_MAX = 10000;
export const INSTRUCTIONS_MAX = 20000;
export const URL_MAX = 1000;
export const INGREDIENT_NOTE_MAX = 200;
export const SECTION_MAX = 60;
export const TAGS_MAX = 10;
export const TAG_MAX = 40;

export const recipeSchema = z.looseObject({
  ...base,
  title: z.string().min(1).max(TITLE_MAX),
  /** dafür gelten die Mengen der Zutaten */
  servings: z.number().int().min(1).max(SERVINGS_MAX),
  minutes: z.number().int().min(1).max(MINUTES_MAX).nullable(),
  /** eine Zeile = ein Schritt */
  instructions: z.string().max(INSTRUCTIONS_MAX),
  source_url: z.string().max(URL_MAX).nullable(),
  /** ab 0027; fehlt in älteren Zeilen auf dem Gerät */
  video_url: z.string().max(URL_MAX).nullish(),
  tags: z.array(z.string()),
  image_path: z.string().max(200).nullable(),
});

export const ingredientSchema = z.looseObject({
  ...base,
  recipe_id: z.uuid(),
  item_id: z.uuid(),
  /** leer = „etwas“ */
  quantity: z.number().positive().nullable(),
  unit: z.string().min(1).max(20).nullable(),
  note: z.string().max(INGREDIENT_NOTE_MAX).nullable(),
  section: z.string().max(SECTION_MAX).nullable(),
  sort_order: z.number().int(),
});

/** Mahlzeiten in ihrer Reihenfolge am Tag */
export const SLOTS = ['breakfast', 'lunch', 'dinner', 'snack'] as const;
export type Slot = (typeof SLOTS)[number];

/** Essensplan. Ohne Tag = nur vorgemerkt; `listed_at` heißt „Einkauf erledigt“, auch wenn nichts fehlte. */
export const mealSchema = z.looseObject({
  ...base,
  planned_on: z.string().refine(isDay).nullable(),
  slot: z.enum(SLOTS).nullable(),
  recipe_id: z.uuid().nullable(),
  title: z.string().max(TITLE_MAX).nullable(),
  servings: z.number().int().min(1).max(SERVINGS_MAX).nullable(),
  listed_at: timestamp.nullable(),
  cooked_at: timestamp.nullable(),
});

export type RecipeRow = z.infer<typeof recipeSchema>;
export type IngredientRow = z.infer<typeof ingredientSchema>;
export type MealRow = z.infer<typeof mealSchema>;

export const recipeTables: SyncTableConfig[] = [
  { name: 'recipes', schema: recipeSchema as z.ZodType<SyncRow>, scope: 'household', indexes: ['household_id'] },
  {
    name: 'recipe_ingredients',
    schema: ingredientSchema as z.ZodType<SyncRow>,
    scope: 'household',
    indexes: ['household_id', 'recipe_id'],
    references: { recipe_id: 'recipes', item_id: 'items' },
    partOf: 'recipe_id',
  },
  {
    name: 'meal_plan_entries',
    schema: mealSchema as z.ZodType<SyncRow>,
    scope: 'household',
    indexes: ['household_id'],
    references: { recipe_id: 'recipes' },
  },
];
