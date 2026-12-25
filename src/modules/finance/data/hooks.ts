import { useCallback, useMemo, useSyncExternalStore } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { personalHouseholdId } from '@/shared/household/ids';
import { useData } from '@/shared/sync/DataProvider';
import type { FinanceRow } from './tables';

export type FinanceData = {
  /** Einnahmen, Ausgaben, Budgets und Einmaliges, eigene private und gemeinsame */
  entries: FinanceRow[];
  /** Im persönlichen Haushalt liest niemand mit: dort gibt es nur einen Topf */
  personal: boolean;
};

/** Sichtbare Einträge. Fremdes Privates kommt nie vom Server; der Filter hier ist nur die zweite Sicherung. */
export const visibleEntries = (rows: readonly FinanceRow[], userId: string): FinanceRow[] =>
  rows.filter((r) => !r.deleted_at && (r.visibility === 'household' || r.created_by === userId));

/** Alles für Seite und Kachel, live und nur aus dem aktiven Haushalt. Gäste bekommen nichts. */
export function useFinance(): FinanceData | undefined {
  const { db, userId, householdId, canWrite } = useData();
  const raw = useLiveQuery(async () => {
    const rows = canWrite ? await db.rows('finance_entries').where('household_id').equals(householdId).toArray() : [];
    return { householdId, rows: rows as FinanceRow[] };
  }, [db, householdId, canWrite]);

  return useMemo(() => {
    // Beim Haushaltswechsel liefert die Abfrage kurz noch den alten Stand: nichts davon zeigen
    if (!raw || raw.householdId !== householdId) return undefined;
    return {
      entries: visibleEntries(raw.rows, userId),
      personal: householdId === personalHouseholdId(userId),
    };
  }, [raw, householdId, userId]);
}

const HIDDEN_KEY = 'homebase.finance.hidden';
const listeners = new Set<() => void>();
/** gilt, wenn sich nichts speichern lässt (privater Modus, Speicher voll) */
let unsaved: boolean | null = null;

export function amountsHidden(): boolean {
  if (unsaved !== null) return unsaved;
  try {
    return localStorage.getItem(HIDDEN_KEY) === '1';
  } catch {
    return false;
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener('storage', listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', listener);
  };
}

/** „Beträge verbergen“: je Gerät, überall im Finanzbereich und in der Kachel */
export function useHiddenAmounts(): [boolean, (hidden: boolean) => void] {
  const hidden = useSyncExternalStore(subscribe, amountsHidden, amountsHidden);
  const set = useCallback((next: boolean) => {
    try {
      localStorage.setItem(HIDDEN_KEY, next ? '1' : '0');
      unsaved = null;
    } catch {
      unsaved = next;
    }
    listeners.forEach((l) => l());
  }, []);
  return [hidden, set];
}
