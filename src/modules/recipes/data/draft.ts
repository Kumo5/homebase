import { cleanName } from '@/shared/catalog/names';
import { resolveMergedItem } from '@/shared/catalog/repository';
import type { ItemRow } from '@/shared/catalog/tables';
import type { ImageDraft } from '@/shared/files/types';
import type { Kitchen } from './kitchen';
import type { FetchedRecipe } from '@/shared/household/fetchRecipe';
import { parseIngredients, type AmountQuestion, type IngredientLine } from './parseIngredient';
import type { ParsedRecipe } from './parseRecipe';
import type { RecipeInput } from './repository';
import { matchName } from './similar';
import { INSTRUCTIONS_MAX, MINUTES_MAX, SERVINGS_MAX, TITLE_MAX, type RecipeRow } from './tables';
import { cleanTags, cleanUrl } from './text';

/** Zutat im Formular. Mengen stehen als Text da, solange getippt wird. */
export type DraftIngredient = {
  key: string;
  id: string | null;
  name: string;
  quantity: string;
  unit: string;
  note: string;
  section: string;
  /** „2–3“ oder „gr.“: erst wählen, dann speichern */
  question: AmountQuestion | null;
  /** „Zwiebel“ ist wirklich etwas anderes als „Zwiebeln“ */
  nameChecked: boolean;
};

export type RecipeDraft = {
  title: string;
  servings: string;
  minutes: string;
  sourceUrl: string;
  videoUrl: string;
  instructions: string;
  /** mit Komma getrennt */
  tags: string;
  ingredients: DraftIngredient[];
};

export const EMPTY_DRAFT: RecipeDraft = { title: '', servings: '4', minutes: '', sourceUrl: '', videoUrl: '', instructions: '', tags: '', ingredients: [] };

export const numberText = (value: number | null): string => (value === null ? '' : String(Math.round(value * 1000) / 1000).replace('.', ','));

export function draftIngredient(line: IngredientLine, section: string | null = null): DraftIngredient {
  return {
    key: crypto.randomUUID(),
    id: null,
    name: line.name,
    quantity: numberText(line.quantity),
    unit: line.unit ?? '',
    note: line.note ?? '',
    section: section ?? '',
    question: line.question,
    nameChecked: false,
  };
}

export function draftFromText(parsed: ParsedRecipe): RecipeDraft {
  return {
    title: parsed.title,
    servings: numberText(parsed.servings),
    minutes: numberText(parsed.minutes),
    sourceUrl: parsed.sourceUrl ?? '',
    videoUrl: '',
    instructions: parsed.instructions,
    tags: '',
    ingredients: parsed.ingredients.map((i) => draftIngredient(i, i.section)),
  };
}

/** Von einer Webseite: Jede Zutatenzeile läuft durch dieselbe Erkennung wie eingefügter Text */
export function draftFromPage(page: FetchedRecipe, url: string): RecipeDraft {
  return draftFromText({
    title: [...cleanName(page.title)].slice(0, TITLE_MAX).join(''),
    servings: page.servings,
    minutes: page.minutes,
    sourceUrl: url,
    ingredients: page.ingredients.flatMap((line) => parseIngredients(line).map((i) => ({ ...i, section: null }))),
    instructions: [...page.steps.join('\n')].slice(0, INSTRUCTIONS_MAX).join(''),
  });
}

export function draftFromRecipe(recipe: RecipeRow, kitchen: Kitchen): RecipeDraft {
  return {
    title: recipe.title,
    servings: String(recipe.servings),
    minutes: numberText(recipe.minutes),
    sourceUrl: recipe.source_url ?? '',
    videoUrl: recipe.video_url ?? '',
    instructions: recipe.instructions,
    tags: recipe.tags.join(', '),
    ingredients: (kitchen.ingredients.get(recipe.id) ?? []).map((row) => ({
      key: row.id,
      id: row.id,
      name: kitchen.items.get(resolveMergedItem(row.item_id, kitchen.items))?.name ?? '',
      quantity: numberText(row.quantity),
      unit: row.unit ?? '',
      note: row.note ?? '',
      section: row.section ?? '',
      question: null,
      nameChecked: true,
    })),
  };
}

/** „1,5“, „1/2“ und „1 1/2“; null = leer, NaN = keine gültige Menge */
export function parseQuantity(value: string): number | null {
  const s = value.trim();
  if (!s) return null;
  const parts = /^(?:(\d+)\s+)?(\d+)\s*\/\s*(\d+)$/.exec(s);
  const n = parts ? Number(parts[1] ?? 0) + Number(parts[2]) / Number(parts[3]) : /^\d+(?:[.,]\d+)?$/.test(s) ? Number(s.replace(',', '.')) : NaN;
  const rounded = Math.round(n * 1000) / 1000;
  return rounded > 0 && rounded <= 100000 ? rounded : NaN;
}

const wholeNumber = (value: string, max: number): number | null => {
  const n = Number(value.trim());
  return /^\d+$/.test(value.trim()) && n >= 1 && n <= max ? n : null;
};

export type DraftErrors = { title?: true; servings?: true; minutes?: true; sourceUrl?: true; videoUrl?: true; ingredients?: 'open' | 'broken' };

/** Offene Rückfrage an einer Zutat? Beides muss beantwortet sein, bevor gespeichert wird. */
export function openQuestion(ingredient: DraftIngredient, items: readonly ItemRow[]): { kind: 'amount'; question: AmountQuestion } | { kind: 'name'; known: ItemRow } | null {
  if (ingredient.question) return { kind: 'amount', question: ingredient.question };
  if (ingredient.nameChecked) return null;
  const match = matchName(ingredient.name, items);
  return match.kind === 'similar' ? { kind: 'name', known: match.item } : null;
}

export function isBroken(ingredient: DraftIngredient): boolean {
  return !cleanName(ingredient.name) || Number.isNaN(parseQuantity(ingredient.quantity));
}

export function draftErrors(draft: RecipeDraft, items: readonly ItemRow[]): DraftErrors {
  const errors: DraftErrors = {};
  if (!cleanName(draft.title)) errors.title = true;
  if (!wholeNumber(draft.servings, SERVINGS_MAX)) errors.servings = true;
  if (draft.minutes.trim() && !wholeNumber(draft.minutes, MINUTES_MAX)) errors.minutes = true;
  if (draft.sourceUrl.trim() && !cleanUrl(draft.sourceUrl)) errors.sourceUrl = true;
  if (draft.videoUrl.trim() && !cleanUrl(draft.videoUrl)) errors.videoUrl = true;
  if (draft.ingredients.some(isBroken)) errors.ingredients = 'broken';
  else if (draft.ingredients.some((i) => openQuestion(i, items))) errors.ingredients = 'open';
  return errors;
}

/** Nur für geprüfte Entwürfe (draftErrors leer) */
export function inputFrom(draft: RecipeDraft): RecipeInput {
  return {
    title: cleanName(draft.title),
    servings: wholeNumber(draft.servings, SERVINGS_MAX) ?? 1,
    minutes: wholeNumber(draft.minutes, MINUTES_MAX),
    source_url: cleanUrl(draft.sourceUrl),
    video_url: cleanUrl(draft.videoUrl),
    instructions: draft.instructions.trim() ? draft.instructions : '',
    tags: cleanTags(draft.tags.split(',')),
    ingredients: draft.ingredients.map((i) => ({
      id: i.id,
      name: cleanName(i.name),
      quantity: parseQuantity(i.quantity),
      unit: i.unit && i.unit !== 'Stück' ? i.unit : null,
      note: cleanName(i.note) || null,
      section: cleanName(i.section) || null,
    })),
  };
}

/**
 * Nicht gespeicherte Entwürfe, solange die App offen ist: Wer mit der Zurück-Taste hinausrutscht, findet seinen Text wieder.
 * `fresh`: gerade aus Text erkannt, nicht liegen geblieben. `start`: der Stand, auf dem der Entwurf aufbaut. Er gehört dazu,
 * sonst sähe beim Speichern alles, was andere inzwischen geändert haben, wie eine eigene Änderung aus.
 */
export type KeptDraft = { draft: RecipeDraft; image: ImageDraft; fresh?: boolean; start?: RecipeDraft };
const kept = new Map<string, KeptDraft>();
export const draftKey = (ctx: { userId: string; householdId: string }, recipeId: string | null) => `${ctx.userId} ${ctx.householdId} ${recipeId ?? 'neu'}`;
export const keptDraft = (key: string) => kept.get(key);
export function keepDraft(key: string, value: KeptDraft | null) {
  if (value) kept.set(key, value);
  else kept.delete(key);
}
