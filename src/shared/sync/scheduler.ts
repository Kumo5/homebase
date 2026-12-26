import { onLocalChange } from '@/shared/db/repository';
import type { SyncEngine } from './engine';
import type { SyncRunResult } from './types';

/** Wann synchronisiert wird (docs/SYNC.md, Abschnitt 5). */
export const LOCAL_CHANGE_DELAY_MS = 2_000;
export const INTERVAL_MS = 60_000;

/**
 * Startet die automatischen Auslöser:
 * beim Start, wenn die Verbindung abreißt oder zurückkommt, wenn die App wieder sichtbar wird,
 * ca. 2 s nach einer lokalen Änderung (gebündelt) und alle 60 s, solange die App sichtbar ist.
 * Rückgabe: Funktion zum Beenden.
 */
export function startSyncScheduler(
  engine: SyncEngine,
  onRun: (promise: Promise<SyncRunResult>) => void,
): () => void {
  let debounce: ReturnType<typeof setTimeout> | undefined;
  const run = () => onRun(engine.sync());
  const visible = () => document.visibilityState === 'visible';

  // Auch wenn sie abreißt: Der Lauf bricht gleich ab und meldet „offline“, sonst bliebe das Wölkchen am Handy verborgen
  const onConnection = () => run();
  const onVisibility = () => {
    if (visible()) run();
  };
  window.addEventListener('online', onConnection);
  window.addEventListener('offline', onConnection);
  document.addEventListener('visibilitychange', onVisibility);

  const interval = setInterval(() => {
    if (visible() && navigator.onLine) run();
  }, INTERVAL_MS);

  const stopListening = onLocalChange(() => {
    clearTimeout(debounce);
    debounce = setTimeout(run, LOCAL_CHANGE_DELAY_MS);
  });

  run();

  return () => {
    window.removeEventListener('online', onConnection);
    window.removeEventListener('offline', onConnection);
    document.removeEventListener('visibilitychange', onVisibility);
    clearInterval(interval);
    clearTimeout(debounce);
    stopListening();
  };
}
