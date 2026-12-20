import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import type { CategoryRow, ItemRow } from '@/shared/catalog/tables';
import { ensureShoppingBasics } from '@/modules/shopping/api';
import type { HomebaseDB } from '@/shared/db/database';
import { reportError } from '@/shared/errors/errors';
import { useData } from '@/shared/sync/DataProvider';
import { localToday } from './expiry';
import { activeLocations, ensurePantryDefaults } from './repository';
import { needsMinimumRepair, repairMergedMinimums } from './minimums';
import type { LocationRow, MinimumRow, StockRow } from './tables';
import { needsStockRepair, repairMergedStock } from './views';

/**
 * Lesen für die Oberfläche (live: Dexie meldet jede Änderung, auch die vom Sync).
 * Immer gefiltert nach dem aktiven Haushalt (docs/VISION.md, Abschnitt 1a).
 */

async function householdRows<T>(db: HomebaseDB, table: string, householdId: string): Promise<T[]> {
  const rows = await db.rows(table).where('household_id').equals(householdId).toArray();
  return rows as unknown as T[];
}

/** Lagerorte, nicht gelöschte, in ihrer Reihenfolge */
export function useLocations(): LocationRow[] | undefined {
  const { db, householdId } = useData();
  return useLiveQuery(
    async () => activeLocations(await householdRows<LocationRow>(db, 'storage_locations', householdId)),
    [db, householdId],
  );
}

/** Posten im Vorrat (nicht aufgebraucht) */
export function useStock(): StockRow[] | undefined {
  const { db, householdId } = useData();
  return useLiveQuery(async () => {
    const rows = await householdRows<StockRow>(db, 'pantry_stock', householdId);
    return rows.filter((s) => !s.deleted_at);
  }, [db, householdId]);
}

/** Weggeworfene Posten (4d), für die Liste „Oft weggeworfen“; die Auswertung macht thrownAwayStats */
export function useThrownAway(): StockRow[] | undefined {
  const { db, householdId } = useData();
  return useLiveQuery(async () => {
    const rows = await householdRows<StockRow>(db, 'pantry_stock', householdId);
    return rows.filter((s) => s.deleted_at && s.outcome === 'weggeworfen');
  }, [db, householdId]);
}

/** Mindestbestände (nicht entfernte) */
export function useMinimums(): MinimumRow[] | undefined {
  const { db, householdId } = useData();
  return useLiveQuery(async () => {
    const rows = await householdRows<MinimumRow>(db, 'pantry_minimums', householdId);
    return rows.filter((m) => !m.deleted_at);
  }, [db, householdId]);
}

/** Kategorien (gemeinsamer Katalog), nicht gelöschte, in ihrer Reihenfolge */
export function useCategories(): CategoryRow[] | undefined {
  const { db, householdId } = useData();
  return useLiveQuery(async () => {
    const rows = await householdRows<CategoryRow>(db, 'categories', householdId);
    return rows
      .filter((c) => !c.deleted_at)
      .sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name, 'de'));
  }, [db, householdId]);
}

/** Bekannte Artikel des Haushalts (auch gelöschte/umgezogene: für Namen und Umzugsketten) */
export function useCatalogItems(): ItemRow[] | undefined {
  const { db, householdId } = useData();
  return useLiveQuery(() => householdRows<ItemRow>(db, 'items', householdId), [db, householdId]);
}

/** Heutiges lokales Datum; springt nach Mitternacht weiter (Prüfung jede Minute und beim Zurückkehren zur App) */
export function useToday(): string {
  const [today, setToday] = useState(() => localToday());
  useEffect(() => {
    const update = () => setToday(localToday());
    const timer = window.setInterval(update, 60_000);
    document.addEventListener('visibilitychange', update);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', update);
    };
  }, []);
  return today;
}

/** Läuft je Datenbank und Haushalt nur einmal, auch wenn die Seite mehrfach geöffnet wird. */
const setupRuns = new WeakMap<HomebaseDB, Map<string, Promise<void>>>();

/**
 * Erster Besuch: Kennt dieses Gerät noch keine Lagerorte, erst den Server fragen (ein anderes Gerät hat sie
 * vielleicht schon angelegt), dann die Vorlagen anlegen. Offline geht es sofort lokal weiter.
 */
export function usePantrySetup(): boolean {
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
        const known = await db.rows('storage_locations').where('household_id').equals(householdId).count();
        if (known === 0 && navigator.onLine) await syncNow().catch(() => undefined);
        // Gäste legen nichts an (dürfen nur lesen)
        if (canWrite) {
          await ensurePantryDefaults(db, { userId, householdId });
          // Kategorien und eine erste Liste braucht auch der Vorrat (Kategorie im Blatt, Ziel-Liste, „Nachkaufen“)
          await ensureShoppingBasics(db, { userId, householdId });
        }
      })();
      runs.set(runKey, run);
      const failed = run;
      failed.catch(() => {
        if (runs?.get(runKey) === failed) runs.delete(runKey);
      });
    }
    run
      .catch((error: unknown) => reportError(error, 'Vorrat vorbereiten'))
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
 * Posten auf umbenannte Artikel umhängen, sobald dieses Gerät einen Umzug kennt (views.ts).
 * Je Haushalt läuft höchstens eine Reparatur; kommt währenddessen Neues an, läuft sie danach noch einmal.
 */
export function useStockRepair(
  stock: readonly StockRow[] | undefined,
  items: readonly ItemRow[] | undefined,
  minimums?: readonly MinimumRow[],
) {
  const { db, userId, householdId, canWrite } = useData();
  useEffect(() => {
    // Gäste reparieren nichts: das macht das Gerät eines Mitglieds
    if (!canWrite || !stock || !items) return;
    if (!needsStockRepair(stock, items) && !needsMinimumRepair(minimums ?? [], items)) return;
    void runRepair(db, userId, householdId);
  }, [db, userId, householdId, canWrite, stock, items, minimums]);
}

type RepairState = { running: boolean; again: boolean };
const repairStates = new WeakMap<HomebaseDB, Map<string, RepairState>>();

async function runRepair(db: HomebaseDB, userId: string, householdId: string) {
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
      await repairMergedStock(db, householdId);
      await repairMergedMinimums(db, { userId, householdId });
    } while (state.again);
  } catch (error) {
    reportError(error, 'Vorrat nach Umbenennen umhängen');
  } finally {
    state.running = false;
  }
}
