import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import type { CategoryRow, ItemRow } from '@/shared/catalog/tables';
import type { HomebaseDB } from '@/shared/db/database';
import { reportError } from '@/shared/errors/errors';
import { useData } from '@/shared/sync/DataProvider';
import { ensureShoppingDefaults } from './repository';
import type { ShoppingEntryRow, ShoppingListRow } from './tables';

/**
 * Lesen für die Oberfläche (live: Dexie meldet jede Änderung, auch die vom Sync).
 * Immer gefiltert nach dem aktiven Haushalt (docs/VISION.md, Abschnitt 1a).
 */

async function householdRows<T>(db: HomebaseDB, table: string, householdId: string): Promise<T[]> {
  const rows = await db.rows(table).where('household_id').equals(householdId).toArray();
  return rows as unknown as T[];
}

export function useLists(): ShoppingListRow[] | undefined {
  const { db, householdId } = useData();
  return useLiveQuery(async () => {
    const rows = await householdRows<ShoppingListRow>(db, 'shopping_lists', householdId);
    return rows
      .filter((l) => !l.deleted_at)
      .sort((a, b) => a.sort_order - b.sort_order || a.created_at.localeCompare(b.created_at));
  }, [db, householdId]);
}

/** Alle Einträge des Haushalts (für die Zähler je Liste und die aktive Liste) */
export function useEntries(): ShoppingEntryRow[] | undefined {
  const { db, householdId } = useData();
  return useLiveQuery(async () => {
    const rows = await householdRows<ShoppingEntryRow>(db, 'shopping_list_entries', householdId);
    return rows.filter((e) => !e.deleted_at);
  }, [db, householdId]);
}

export function useItems(): ItemRow[] | undefined {
  const { db, householdId } = useData();
  return useLiveQuery(() => householdRows<ItemRow>(db, 'items', householdId), [db, householdId]);
}

export function useCategories(): CategoryRow[] | undefined {
  const { db, householdId } = useData();
  return useLiveQuery(async () => {
    const rows = await householdRows<CategoryRow>(db, 'categories', householdId);
    return rows.filter((c) => !c.deleted_at).sort((a, b) => a.sort_order - b.sort_order);
  }, [db, householdId]);
}

/** Läuft je Datenbank und Haushalt nur einmal, auch wenn die Seite mehrfach geöffnet wird. */
const setupRuns = new WeakMap<HomebaseDB, Map<string, Promise<void>>>();

/**
 * Erster Besuch: Hat dieser Haushalt lokal noch keine Kategorien, erst den Server fragen (ein anderes Gerät
 * hat vielleicht schon alles angelegt), dann fehlende Startdaten anlegen. Offline geht es sofort lokal weiter.
 */
export function useShoppingSetup(): boolean {
  const { db, userId, householdId, syncNow } = useData();
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let runs = setupRuns.get(db);
    if (!runs) setupRuns.set(db, (runs = new Map()));
    let run = runs.get(householdId);
    if (!run) {
      run = (async () => {
        const known = await db.rows('categories').where('household_id').equals(householdId).count();
        if (known === 0 && navigator.onLine) await syncNow().catch(() => undefined);
        await ensureShoppingDefaults(db, { userId, householdId });
      })();
      runs.set(householdId, run);
      const failed = run;
      // Fehlgeschlagen → beim nächsten Öffnen der Seite erneut versuchen, nicht erst nach Neuladen
      failed.catch(() => {
        if (runs?.get(householdId) === failed) runs.delete(householdId);
      });
    }
    run
      .catch((error: unknown) => reportError(error, 'Einkauf vorbereiten'))
      .finally(() => {
        if (!cancelled) setReady(true);
      });
    return () => {
      cancelled = true;
    };
  }, [db, userId, householdId, syncNow]);

  return ready;
}
