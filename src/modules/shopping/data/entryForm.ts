import type { EntryPatch } from './repository';

/** „1,5“ → 1.5; leer → null; ungültig → undefined */
export function parseQuantity(text: string): number | null | undefined {
  const trimmed = text.trim();
  if (!trimmed) return null;
  const n = Number(trimmed.replace(',', '.'));
  return Number.isFinite(n) && n > 0 && n <= 100000 ? n : undefined;
}

export function formatQuantityInput(n: number | null): string {
  return n == null ? '' : String(n).replace('.', ',');
}

export type EntryFormValues = {
  quantity: string;
  unit: string;
  note: string;
  /** gewählte Kategorie ('' = ohne) */
  categoryId: string;
  /** Kategorie beim Öffnen des Blatts ('' = ohne oder gelöscht) */
  initialCategoryId: string;
  /** gewähltes Geschäft ('' = ohne); fehlt = Feld nicht im Formular */
  storeId?: string;
  initialStoreId?: string;
  /** gewählte Priorität (ID; „Normal“ wird als leer gespeichert) */
  priorityId?: string;
  initialPriorityId?: string;
  /** ID von „Normal“ */
  normalPriorityId?: string;
};

/**
 * Formularwerte → Änderung für `updateEntry`. Kategorie, Geschäft und Priorität werden nur mitgeschickt, wenn
 * die Person etwas anderes gewählt hat (ein gelöschter Wert wird so nicht still überschrieben).
 * Rückgabe `null` = Menge ungültig.
 */
export function entryPatchFromForm(values: EntryFormValues): EntryPatch | null {
  const quantity = parseQuantity(values.quantity);
  if (quantity === undefined) return null;
  const priority = values.priorityId ?? '';
  return {
    quantity,
    unit: values.unit || null,
    note: values.note.trim().slice(0, 200) || null,
    ...(values.categoryId !== values.initialCategoryId ? { category_id: values.categoryId || null } : {}),
    ...(values.storeId !== undefined && values.storeId !== values.initialStoreId ? { store_id: values.storeId || null } : {}),
    ...(values.priorityId !== undefined && values.priorityId !== values.initialPriorityId
      ? { priority_id: priority && priority !== values.normalPriorityId ? priority : null }
      : {}),
  };
}
