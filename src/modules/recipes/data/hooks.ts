import { useEffect } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { reportError, toUserMessage } from '@/shared/errors/errors';
import { useData } from '@/shared/sync/DataProvider';
import { notify } from '@/shared/ui/notify';
import { loadKitchen, type Kitchen } from './kitchen';
import { repairMergedIngredients } from './repository';

export function showError(error: unknown, context: string) {
  reportError(error, context);
  notify.error(toUserMessage(error));
}

/** Rezepte samt Vorrat und Listen, live und nur aus dem aktiven Haushalt */
export function useKitchen(): Kitchen | undefined {
  const { db, householdId, canWrite } = useData();
  const kitchen = useLiveQuery(() => loadKitchen(db, householdId), [db, householdId]);
  // Beim Haushaltswechsel liefert die Abfrage kurz noch den alten Stand: nichts davon zeigen
  const current = kitchen?.householdId === householdId ? kitchen : undefined;

  // Umbenannte Artikel: Zutaten umhängen. Gäste reparieren nichts, das macht das Gerät eines Mitglieds
  const stale = Boolean(current && [...current.ingredients.values()].some((rows) => rows.some((r) => current.items.get(r.item_id)?.merged_into)));
  useEffect(() => {
    if (!canWrite || !stale) return;
    repairMergedIngredients(db, householdId).catch((error: unknown) => reportError(error, 'Zutaten nach Umbenennen umhängen'));
  }, [db, householdId, canWrite, stale]);
  return current;
}
