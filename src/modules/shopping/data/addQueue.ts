import type { HouseholdContext } from '@/shared/catalog/repository';
import type { QuickInput } from '@/shared/catalog/quickInput';
import type { HomebaseDB } from '@/shared/db/database';
import { t } from '@/shared/i18n';
import { priorityInfo } from './priorities';
import { addToList } from './repository';
import type { PriorityRow } from './tables';

/**
 * Hinzufügen läuft streng nacheinander: Ein Doppeltipp auf einen Favoriten sieht beim zweiten Mal den
 * ersten Eintrag schon und legt keinen zweiten an.
 */
let queue: Promise<unknown> = Promise.resolve();

export function inAddQueue<T>(task: () => Promise<T>): Promise<T> {
  const result = queue.then(task);
  queue = result.catch(() => undefined);
  return result;
}

/** Trägt etwas ein. `known`: Hinweis, wenn es schon auf der Liste stand. `name`: so heißt der Artikel; null = nichts eingetragen */
export async function addQueued(db: HomebaseDB, ctx: HouseholdContext, listId: string, input: QuickInput): Promise<{ name: string | null; known: string | null }> {
  const result = await inAddQueue(() => addToList(db, ctx, listId, input));
  if (result.status === 'empty') return { name: null, known: null };
  const { name } = result.item;
  if (result.status !== 'exists') return { name, known: null };
  const known = (text: string) => ({ name, known: text });
  if (!result.updated) return known(t('shopping.add.already', { name }));
  if (!result.priorityChanged) return known(t('shopping.add.alreadyUpdated', { name }));
  const rows = (await db.rows('shopping_priorities').where('household_id').equals(ctx.householdId).toArray()) as PriorityRow[];
  const priority = priorityInfo(rows, ctx.householdId).byId.get(result.entry.priority_id ?? '')?.name ?? '';
  return known(t(result.quantityChanged ? 'shopping.add.alreadyBoth' : 'shopping.add.alreadyPriority', { name, priority }));
}
