import { useSyncExternalStore } from 'react';
import { VISIBLE_ERROR_ATTEMPTS } from './backoff';
import type { ErrorKind, SyncRunResult } from './types';

/**
 * Sync-Zustand für die Anzeige (Sync-Symbol, Einstellungen → Sync-Details).
 * - syncing: gerade läuft ein Abgleich
 * - offline: keine Verbindung, Änderungen warten
 * - auth:    Sitzung muss erneuert werden
 * - error:   ein dauerhafter Fehler (nach mehreren Versuchen)
 * - waiting: ein vorübergehender Fehler, wird still wiederholt
 * - ok:      alles übertragen, was möglich war
 */
export type SyncPhase = 'idle' | 'syncing' | 'offline' | 'auth' | 'error' | 'waiting' | 'ok';

export type SyncStatus = {
  phase: SyncPhase;
  lastSuccessAt: string | null;
  lastErrorMessage: string | null;
};

export function phaseFromResult(result: SyncRunResult, maxPermanentAttempts: number): SyncPhase {
  if (result.ok) return 'ok';
  const kind: ErrorKind | undefined = result.errorKind;
  if (kind === 'offline') return 'offline';
  if (kind === 'auth') return 'auth';
  if (kind === 'permanent' && maxPermanentAttempts >= VISIBLE_ERROR_ATTEMPTS) return 'error';
  return 'waiting';
}

export type SyncStatusStore = {
  get(): SyncStatus;
  set(patch: Partial<SyncStatus>): void;
  subscribe(listener: () => void): () => void;
};

export function createSyncStatusStore(): SyncStatusStore {
  let state: SyncStatus = { phase: 'idle', lastSuccessAt: null, lastErrorMessage: null };
  const listeners = new Set<() => void>();
  return {
    get: () => state,
    set(patch) {
      state = { ...state, ...patch };
      for (const l of listeners) l();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

export function useSyncStatusStore(store: SyncStatusStore): SyncStatus {
  return useSyncExternalStore(store.subscribe, store.get, store.get);
}
