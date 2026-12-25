import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { reportError } from '@/shared/errors/errors';
import { personalHouseholdId } from '@/shared/household/ids';
import { useToday } from '@/shared/lib/useToday';
import { useHiddenModules } from '@/shared/modules/hiddenModules';
import { useModules } from '@/shared/modules/ModulesContext';
import type { ModuleManifest } from '@/shared/modules/types';
import { useData } from '@/shared/sync/DataProvider';
import { findHits, indexEntries, searchWords } from './match';
import type { SearchEntry, SearchProvider } from './types';

/** Bereiche mit Suche, die es hier gibt: ohne auf dem Gerät ausgeblendete, bei Gästen ohne die nur für Mitglieder */
export function useSearchAreas(): ModuleManifest[] {
  const modules = useModules();
  const { hidden } = useHiddenModules();
  return useMemo(() => modules.filter((m) => m.search && !hidden.has(m.id)).sort((a, b) => a.order - b.order), [modules, hidden]);
}

export type HitGroup = { module: ModuleManifest; hits: SearchEntry[] };

/** Treffer je Bereich; undefined = wird noch gelesen */
export function useSearch(query: string): HitGroup[] | undefined {
  const { db, userId, householdId } = useData();
  const today = useToday();
  const areas = useSearchAreas();
  const [providers, setProviders] = useState<{ module: ModuleManifest; search: SearchProvider }[]>();

  // Zuerst den Code der Bereiche laden: In der Live-Abfrage selbst darf nur auf Dexie gewartet werden
  useEffect(() => {
    let cancelled = false;
    void Promise.all(
      areas.map(async (module) => {
        try {
          return [{ module, search: await module.search!() }];
        } catch (error) {
          reportError(error, `Suche laden: ${module.id}`);
          return [];
        }
      }),
    ).then((loaded) => {
      if (!cancelled) setProviders(loaded.flat());
    });
    return () => {
      cancelled = true;
    };
  }, [areas]);

  const read = useLiveQuery(async () => {
    if (!providers) return undefined;
    const context = { db, userId, householdId, personal: householdId === personalHouseholdId(userId), today };
    const groups = await Promise.all(
      providers.map(async ({ module, search }) => {
        try {
          return { module, index: indexEntries(await search(context)) };
        } catch (error) {
          // Ein Bereich mit einem Fehler darf die anderen nicht mitreißen
          reportError(error, `Suche: ${module.id}`);
          return { module, index: [] };
        }
      }),
    );
    return { householdId, providers, groups };
  }, [db, userId, householdId, today, providers]);

  const words = useMemo(() => searchWords(query), [query]);
  return useMemo(() => {
    // Nach einem Wechsel von Haushalt oder Rolle liefert die Abfrage kurz noch den alten Stand: nichts davon zeigen
    if (!read || read.householdId !== householdId || read.providers !== providers) return undefined;
    const allowed = new Set(areas.map((m) => m.id));
    return read.groups
      .filter((group) => allowed.has(group.module.id))
      .map(({ module, index }) => ({ module, hits: findHits(index, words) }))
      .filter((group) => group.hits.length > 0);
  }, [read, householdId, providers, areas, words]);
}
