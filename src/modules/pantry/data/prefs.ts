import { useCallback, useState } from 'react';
import { STOCK_SORTS, type StockSort } from './views';

/**
 * Einstellungen des Vorrats, die nur dieses Gerät betreffen (Phase 4c): zuletzt gewählter Lagerort (Startansicht,
 * Entscheidung 2026-12-19) und Sortierung. Je Haushalt in localStorage, nicht synchronisiert.
 */
export type PantryPrefs = { ort: string | null; sort: StockSort };

const DEFAULTS: PantryPrefs = { ort: null, sort: 'ablauf' };
const key = (householdId: string) => `homebase.pantry.${householdId}`;

export function readPantryPrefs(householdId: string): PantryPrefs {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(key(householdId)) ?? '{}');
    if (!parsed || typeof parsed !== 'object') return DEFAULTS;
    const raw = parsed as Record<string, unknown>;
    return {
      ort: typeof raw.ort === 'string' ? raw.ort : null,
      sort: STOCK_SORTS.includes(raw.sort as StockSort) ? (raw.sort as StockSort) : DEFAULTS.sort,
    };
  } catch {
    return DEFAULTS;
  }
}

export function writePantryPrefs(householdId: string, prefs: PantryPrefs) {
  try {
    localStorage.setItem(key(householdId), JSON.stringify(prefs));
  } catch {
    // privater Modus o. Ä.: dann eben nicht merken
  }
}

export function usePantryPrefs(householdId: string): [PantryPrefs, (patch: Partial<PantryPrefs>) => void] {
  const [prefs, setPrefs] = useState(() => readPantryPrefs(householdId));
  const update = useCallback(
    (patch: Partial<PantryPrefs>) =>
      setPrefs((prev) => {
        const next = { ...prev, ...patch };
        writePantryPrefs(householdId, next);
        return next;
      }),
    [householdId],
  );
  return [prefs, update];
}
