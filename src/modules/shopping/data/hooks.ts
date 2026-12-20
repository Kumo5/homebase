import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { activeStores } from '@/shared/catalog/manage';
import type { CategoryRow, ItemRow, StoreRow } from '@/shared/catalog/tables';
import type { HomebaseDB } from '@/shared/db/database';
import { reportError } from '@/shared/errors/errors';
import { useData } from '@/shared/sync/DataProvider';
import { needsMergeRepair, repairMergedEntries } from './merge';
import { ensureShoppingDefaults } from './repository';
import type { PriorityRow, ShoppingEntryRow, ShoppingListRow } from './tables';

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

/** Prioritäten des Haushalts (alle, auch gelöschte: Einträge darauf zählen als „Normal“) */
export function usePriorityRows(): PriorityRow[] | undefined {
  const { db, householdId } = useData();
  return useLiveQuery(() => householdRows<PriorityRow>(db, 'shopping_priorities', householdId), [db, householdId]);
}

/** Geschäfte des Haushalts, nicht gelöschte, in ihrer Reihenfolge */
export function useStores(): StoreRow[] | undefined {
  const { db, householdId } = useData();
  return useLiveQuery(async () => activeStores(await householdRows<StoreRow>(db, 'stores', householdId)), [db, householdId]);
}

/** Läuft je Datenbank und Haushalt nur einmal, auch wenn die Seite mehrfach geöffnet wird. */
const setupRuns = new WeakMap<HomebaseDB, Map<string, Promise<void>>>();

/**
 * Erster Besuch: Hat dieser Haushalt lokal noch keine Kategorien (oder Prioritäten), erst den Server fragen (ein anderes Gerät
 * hat vielleicht schon alles angelegt), dann fehlende Startdaten anlegen. Offline geht es sofort lokal weiter.
 */
export function useShoppingSetup(): boolean {
  const { db, userId, householdId, syncNow, canWrite } = useData();
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let runs = setupRuns.get(db);
    if (!runs) setupRuns.set(db, (runs = new Map()));
    // je Haushalt und Rolle: Wird ein Gast zum Mitglied, legt die App fehlende Vorlagen gleich an
    const runKey = `${householdId}:${canWrite}`;
    let run = runs.get(runKey);
    if (!run) {
      run = (async () => {
        const known = await db.rows('categories').where('household_id').equals(householdId).count();
        // Prioritäten gibt es erst seit Phase 3c: auch dann zuerst fragen, ob ein anderes Gerät sie schon hat
        const knownPriorities = await db.rows('shopping_priorities').where('household_id').equals(householdId).count();
        if ((known === 0 || knownPriorities === 0) && navigator.onLine) await syncNow().catch(() => undefined);
        // Gäste legen nichts an (dürfen nur lesen); die Vorlagen kommen vom Eigentümer
        if (canWrite) await ensureShoppingDefaults(db, { userId, householdId });
      })();
      runs.set(runKey, run);
      const failed = run;
      // Fehlgeschlagen → beim nächsten Öffnen der Seite erneut versuchen, nicht erst nach Neuladen
      failed.catch(() => {
        if (runs?.get(runKey) === failed) runs.delete(runKey);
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
  }, [db, userId, householdId, syncNow, canWrite]);

  return ready;
}

/**
 * Einträge auf umbenannte (umgezogene) Artikel umhängen, sobald dieses Gerät einen Umzug kennt: nach dem
 * eigenen Umbenennen und nach jedem Abgleich mit einem Gerät, das umbenannt hat (merge.ts).
 * Je Haushalt läuft höchstens eine Reparatur; kommt währenddessen Neues an, läuft sie danach noch einmal.
 */
export function useMergeRepair(entries: readonly ShoppingEntryRow[] | undefined, items: readonly ItemRow[] | undefined) {
  const { db, householdId, canWrite } = useData();
  useEffect(() => {
    // Gäste reparieren nichts: das macht das Gerät eines Mitglieds
    if (!canWrite || !entries || !items || !needsMergeRepair(entries, items)) return;
    void runRepair(db, householdId);
  }, [db, householdId, canWrite, entries, items]);
}

type RepairState = { running: boolean; again: boolean };
const repairStates = new WeakMap<HomebaseDB, Map<string, RepairState>>();

async function runRepair(db: HomebaseDB, householdId: string) {
  let states = repairStates.get(db);
  if (!states) repairStates.set(db, (states = new Map()));
  const state = states.get(householdId) ?? { running: false, again: false };
  states.set(householdId, state);
  if (state.running) {
    state.again = true;
    return;
  }
  state.running = true;
  try {
    do {
      state.again = false;
      await repairMergedEntries(db, householdId);
    } while (state.again);
  } catch (error) {
    reportError(error, 'Einträge nach Umbenennen umhängen');
  } finally {
    state.running = false;
  }
}
