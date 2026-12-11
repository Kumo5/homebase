import { useCallback, useSyncExternalStore } from 'react';

/**
 * Welche Bereiche auf diesem Gerät ausgeblendet sind. Vorerst nur lokal gespeichert;
 * ab Phase 1b kann das ins Profil wandern, damit es auf allen Geräten gilt.
 */
const STORAGE_KEY = 'homebase.hiddenModules';
const listeners = new Set<() => void>();

let cache: { raw: string | null; set: ReadonlySet<string> } = { raw: null, set: new Set() };

function read(): ReadonlySet<string> {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(STORAGE_KEY);
  } catch {
    return cache.set;
  }
  if (raw === cache.raw) return cache.set;
  let ids: string[] = [];
  try {
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    if (Array.isArray(parsed)) ids = parsed.filter((x): x is string => typeof x === 'string');
  } catch {
    ids = [];
  }
  cache = { raw, set: new Set(ids) };
  return cache.set;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener('storage', listener); // Änderungen aus anderen Tabs
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', listener);
  };
}

export function useHiddenModules() {
  const hidden = useSyncExternalStore(subscribe, read, read);

  const setHidden = useCallback((id: string, isHidden: boolean) => {
    const next = new Set(read());
    if (isHidden) next.add(id);
    else next.delete(id);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify([...next]));
    } catch {
      // Speichern nicht möglich (privater Modus): Einstellung gilt dann nicht dauerhaft.
    }
    listeners.forEach((l) => l());
  }, []);

  return { hidden, setHidden };
}
