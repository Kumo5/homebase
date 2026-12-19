import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { signOutThisDevice } from '@/shared/auth/auth';
import { deleteDatabase, openDatabase, type HomebaseDB } from '@/shared/db/database';
import { reportError, toUserMessage } from '@/shared/errors/errors';
import { combineResults, createFileSync, type FileRunResult, type FileSync } from '@/shared/files/fileSync';
import { createSupabaseFileTransport, createSupabaseReferenceCheck } from '@/shared/files/supabaseFiles';
import { requestPersistentStorage } from '@/shared/pwa/persistStorage';
import { ensurePersonalHousehold } from '@/shared/household/bootstrap';
import type { HouseholdRole } from '@/shared/household/tables';
import { t } from '@/shared/i18n';
import { getSupabase } from '@/shared/supabase/client';
import { Button } from '@/shared/ui/button';
import { LoadingScreen } from '@/shared/ui/loading-screen';
import { createSyncEngine } from './engine';
import { startSyncScheduler } from './scheduler';
import { createSyncStatusStore, phaseFromResult, type SyncStatusStore } from './status';
import { createSupabaseTransport } from './supabaseTransport';
import { TransportError, type SyncRunResult, type SyncTableConfig } from './types';

export type DataContextValue = {
  db: HomebaseDB;
  userId: string;
  email: string | null;
  householdId: string;
  role: HouseholdRole;
  /** alle Sync-Tabellen in Upload-Reihenfolge (z. B. für den JSON-Export) */
  tables: readonly SyncTableConfig[];
  status: SyncStatusStore;
  /** Bilder: hochladen/löschen läuft mit jedem Sync, Herunterladen bei Bedarf (docs/SYNC.md Abschnitt 7a) */
  files: FileSync;
  /** manueller Sync (ignoriert Wartezeiten nach Fehlern) */
  syncNow: () => Promise<SyncRunResult>;
  /** Abmelden: lokale Daten dieses Kontos löschen, dann abmelden (docs/SYNC.md, Abschnitt 8) */
  logout: () => Promise<void>;
};

const DataContext = createContext<DataContextValue | null>(null);

/** Tabellen mit der Spalte image_path (Migrationen 0007, 0010). Nur diese prüft das Löschen von Bildern. */
const IMAGE_TABLES = ['items', 'categories', 'storage_locations'];


/** Text für die letzte Fehlermeldung in den Sync-Details */
function describe(error: unknown): string {
  if (error instanceof TransportError) {
    if (error.code === 'PGRST106') return t('sync.error.schemaNotExposed');
    if (error.kind === 'permanent') return t('sync.error.permanent');
    if (error.kind === 'offline') return t('sync.status.offline');
    if (error.kind === 'auth') return t('sync.status.auth');
    return t('sync.status.waiting');
  }
  return toUserMessage(error);
}

/**
 * Richtet nach dem Login alles für ein Konto ein: lokale Datenbank, Sync-Engine, automatische
 * Auslöser und den Haushalt (beim ersten Login anlegen). Kinder werden erst gezeigt, wenn das steht.
 */
export function DataProvider({
  userId,
  email,
  tables,
  children,
}: {
  userId: string;
  email: string | null;
  /** alle Sync-Tabellen in Upload-Reihenfolge (Fundament zuerst) */
  tables: readonly SyncTableConfig[];
  children: ReactNode;
}) {
  const [value, setValue] = useState<DataContextValue | null>(null);
  const [failure, setFailure] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    let stopScheduler: (() => void) | undefined;
    let householdId: string | null = null;

    const db = openDatabase(userId, tables);
    const engine = createSyncEngine({
      db,
      transport: createSupabaseTransport(getSupabase()),
      tables,
      getHouseholdId: () => householdId,
    });
    const imageTables = IMAGE_TABLES.filter((name) => tables.some((t) => t.name === name));
    const files = createFileSync({
      db,
      transport: createSupabaseFileTransport(getSupabase()),
      imageTables,
      referencedOnServer: createSupabaseReferenceCheck(getSupabase(), imageTables),
    });
    const fileError = (error: unknown): FileRunResult => ({
      ok: false,
      uploaded: 0,
      removed: 0,
      errorKind: 'transient',
      error,
    });
    // Jeder Lauf: erst Bilder hochladen (damit eine Zeile möglichst nie vor ihrem Bild ankommt), dann Datenzeilen,
    // zuletzt nicht mehr gebrauchte Bilder löschen (der Server kennt dann den neuen Stand der Zeilen)
    const runAll = async (options?: { manual?: boolean }): Promise<SyncRunResult> => {
      const uploadResult = await files.run({ deletes: false }).catch(fileError);
      const result = await engine.sync(options);
      const deleteResult = await files.run({ uploads: false }).catch(fileError);
      return combineResults(combineResults(result, uploadResult), deleteResult);
    };
    const status = createSyncStatusStore();

    const track = (run: Promise<SyncRunResult>): Promise<SyncRunResult> => {
      status.set({ phase: 'syncing' });
      return run
        .then(async (result) => {
          const maxAttempts = (await db._outbox.toArray())
            .filter((e) => e.error_kind === 'permanent')
            .reduce((max, e) => Math.max(max, e.attempts), 0);
          status.set({
            phase: phaseFromResult(result, maxAttempts),
            lastSuccessAt: result.ok ? new Date().toISOString() : status.get().lastSuccessAt,
            lastErrorMessage: result.error ? describe(result.error) : null,
          });
          if (result.error) reportError(result.error, 'Sync');
          return result;
        })
        .catch((error: unknown) => {
          if (!cancelled) reportError(error, 'Sync');
          status.set({ phase: 'waiting', lastErrorMessage: describe(error) });
          return { ok: false, uploaded: 0, downloaded: 0, conflicts: 0, errorKind: 'transient', error } as SyncRunResult;
        });
    };

    // Lokale Daten dauerhaft behalten (nur angemeldet: vorher gibt es nichts zu schützen)
    void requestPersistentStorage();

    (async () => {
      const lastSuccess = (await db._sync_state.toArray())
        .map((s) => s.last_success_at)
        .filter((v): v is string => Boolean(v))
        .sort()
        .pop();
      status.set({ lastSuccessAt: lastSuccess ?? null });

      const current = await ensurePersonalHousehold({
        db,
        userId,
        email,
        pull: () => (navigator.onLine ? track(runAll({ manual: true })) : Promise.resolve()),
      });
      if (cancelled) return;
      householdId = current.householdId;
      stopScheduler = startSyncScheduler({ sync: runAll }, (run) => void track(run));

      setValue({
        db,
        userId,
        email,
        householdId: current.householdId,
        role: current.role,
        tables,
        status,
        files,
        syncNow: () => track(runAll({ manual: true })),
        logout: async () => {
          stopScheduler?.();
          // Erst abmelden (die Oberfläche wechselt zur Anmeldeseite und gibt die Datenbank frei),
          // dann die lokalen Daten dieses Kontos löschen.
          const signedOut = await signOutThisDevice();
          db.close();
          await deleteDatabase(userId);
          if (!signedOut) window.location.reload();
        },
      });
    })().catch((error: unknown) => {
      if (cancelled) return;
      reportError(error, 'Start');
      setFailure(toUserMessage(error));
    });

    return () => {
      cancelled = true;
      stopScheduler?.();
      db.close();
      setValue(null);
    };
  }, [userId, email, tables]);

  if (failure) {
    return (
      <div role="alert" className="flex min-h-dvh flex-col items-center justify-center gap-4 px-6 text-center">
        <p className="max-w-sm">{failure}</p>
        <Button onClick={() => window.location.reload()}>{t('error.reload')}</Button>
      </div>
    );
  }
  if (!value) return <LoadingScreen label={t('household.preparing')} />;
  return <DataContext.Provider value={value}>{children}</DataContext.Provider>;
}

export function useData(): DataContextValue {
  const value = useContext(DataContext);
  if (!value) throw new Error('useData außerhalb von DataProvider');
  return value;
}
