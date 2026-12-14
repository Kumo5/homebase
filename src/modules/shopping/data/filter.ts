import { useCallback, useSyncExternalStore } from 'react';
import type { EntryView } from './grouping';
import { effectivePriorityId, type PriorityInfo } from './priorities';

/**
 * Filter im Einkauf (Phase 3c): nach Priorität (nur im Einkaufsmodus) und nach Geschäft (Liste und
 * Einkaufsmodus). Beide gelten zusammen (UND). Jedes Gerät merkt sich seinen Filter selbst (localStorage,
 * je Haushalt): Wer im Laden „nur Dringend“ einstellt, ändert nichts bei den anderen.
 *
 * - null = alle. Eine Auswahl, deren Prioritäten/Geschäfte es nicht mehr gibt, zählt ebenfalls als „alle“.
 * - Einträge OHNE Geschäft bleiben beim Geschäftsfilter immer sichtbar (Brot gibt es überall).
 */
export type EntryFilter = { priorities: string[] | null; stores: string[] | null };

export const NO_FILTER: EntryFilter = { priorities: null, stores: null };

/** Nur die IDs behalten, die es noch gibt; leer → null (= alle) */
function valid(selection: readonly string[] | null, existing: ReadonlySet<string>): ReadonlySet<string> | null {
  if (!selection) return null;
  const kept = selection.filter((id) => existing.has(id));
  return kept.length ? new Set(kept) : null;
}

export type FilterResult = { visible: EntryView[]; hidden: number };

export function applyEntryFilter(
  entries: readonly EntryView[],
  filter: EntryFilter,
  options: { priorities: PriorityInfo; storeIds: ReadonlySet<string>; usePriority: boolean },
): FilterResult {
  const priorities = options.usePriority ? valid(filter.priorities, new Set(options.priorities.byId.keys())) : null;
  const stores = valid(filter.stores, options.storeIds);
  if (!priorities && !stores) return { visible: [...entries], hidden: 0 };
  const visible = entries.filter((e) => {
    if (priorities && !priorities.has(effectivePriorityId(e, options.priorities))) return false;
    const storeId = e.store_id && options.storeIds.has(e.store_id) ? e.store_id : null;
    if (stores && storeId && !stores.has(storeId)) return false;
    return true;
  });
  return { visible, hidden: entries.length - visible.length };
}

/** Ist der Filter wirksam (gibt es noch etwas, das er ausblenden kann)? */
export function isFilterActive(
  filter: EntryFilter,
  options: { priorityIds: ReadonlySet<string>; storeIds: ReadonlySet<string>; usePriority: boolean },
): boolean {
  return Boolean((options.usePriority && valid(filter.priorities, options.priorityIds)) || valid(filter.stores, options.storeIds));
}

/** Auswahl umschalten: „Alle“ = null; das letzte Abwählen führt zurück zu „alle“ */
export function toggleSelection(selection: readonly string[] | null, id: string): string[] | null {
  const current = selection ?? [];
  const next = current.includes(id) ? current.filter((x) => x !== id) : [...current, id];
  return next.length ? next : null;
}

// ------------------------------------------------------------------------------- gespeichert je Gerät

const PREFIX = 'homebase.shopping.filter.';
const listeners = new Set<() => void>();
const cache = new Map<string, { raw: string | null; value: EntryFilter }>();

function ids(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  const list = value.filter((x): x is string => typeof x === 'string');
  return list.length ? list : null;
}

function read(householdId: string): EntryFilter {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(PREFIX + householdId);
  } catch {
    return cache.get(householdId)?.value ?? NO_FILTER;
  }
  const cached = cache.get(householdId);
  if (cached && cached.raw === raw) return cached.value;
  let value = NO_FILTER;
  try {
    const parsed = raw ? (JSON.parse(raw) as Record<string, unknown>) : null;
    if (parsed && typeof parsed === 'object') value = { priorities: ids(parsed.priorities), stores: ids(parsed.stores) };
  } catch {
    value = NO_FILTER;
  }
  cache.set(householdId, { raw, value });
  return value;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener('storage', listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', listener);
  };
}

/** Filter dieses Geräts für den Haushalt lesen und ändern */
export function useEntryFilter(householdId: string): [EntryFilter, (next: EntryFilter) => void] {
  const getSnapshot = useCallback(() => read(householdId), [householdId]);
  const filter = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  const setFilter = useCallback(
    (next: EntryFilter) => {
      try {
        if (!next.priorities && !next.stores) localStorage.removeItem(PREFIX + householdId);
        else localStorage.setItem(PREFIX + householdId, JSON.stringify(next));
      } catch {
        // Speichern nicht möglich (privater Modus): dann gilt der Filter nur bis zum Neuladen
        cache.set(householdId, { raw: '\u0000', value: next });
      }
      listeners.forEach((l) => l());
    },
    [householdId],
  );
  return [filter, setFilter];
}
