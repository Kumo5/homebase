import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { notify } from '@/shared/ui/notify';
import { isAccountGone, refreshSession, signOutThisDevice } from '@/shared/auth/auth';
import { clearPendingReset } from '@/shared/auth/passwordReset';
import { assertSecondFactor, isSecondFactorError, needsCode } from '@/shared/auth/secondFactor';
import { readStoredUser } from '@/shared/auth/AuthProvider';
import { markForWipe, setLoginNotice, wipeDevice } from '@/shared/auth/deviceCleanup';
import { openDatabase, type HomebaseDB } from '@/shared/db/database';
import { AppError, reportError, toUserMessage } from '@/shared/errors/errors';
import { combineResults, createFileSync, type FileRunResult, type FileSync } from '@/shared/files/fileSync';
import { createSupabaseFileTransport, createSupabaseReferenceCheck } from '@/shared/files/supabaseFiles';
import { leavePush } from '@/shared/push/push';
import { requestPersistentStorage } from '@/shared/pwa/persistStorage';
import { ensurePersonalHousehold } from '@/shared/household/bootstrap';
import {
  activeHouseholdIds,
  myHouseholds,
  pickActive,
  readActivePreference,
  writeActivePreference,
  type MyHousehold,
} from '@/shared/household/households';
import { personalHouseholdId } from '@/shared/household/ids';
import { cleanDeletedHouseholds } from '@/shared/household/cleanHousehold';
import { purgeGuestData, purgeLostHouseholds } from '@/shared/household/purge';
import type { HouseholdRole } from '@/shared/household/tables';
import { t } from '@/shared/i18n';
import { getSupabase } from '@/shared/supabase/client';
import { Button } from '@/shared/ui/button';
import { LoadingScreen } from '@/shared/ui/loading-screen';
import { createSyncEngine } from './engine';
import { createRealtimeSignals, createSupabaseSignalAdapter, type RealtimeSignals } from './realtime';
import { startSyncScheduler } from './scheduler';
import { ownAccessToken, sessionProblem } from './session';
import { createSyncStatusStore, phaseFromResult, type SyncStatusStore } from './status';
import { createSupabaseTransport } from './supabaseTransport';
import { TransportError, type SyncRunResult, type SyncTableConfig } from './types';

export type DataContextValue = {
  db: HomebaseDB;
  userId: string;
  email: string | null;
  /** aktiver Haushalt (alle Module zeigen nur ihn) */
  householdId: string;
  role: HouseholdRole;
  /** false für Gäste: nur ansehen (Phase 7b). Die Oberfläche blendet Bearbeiten aus, putRow sperrt zusätzlich. */
  canWrite: boolean;
  /** alle Haushalte des Kontos, persönlicher zuerst (Phase 7a) */
  households: MyHousehold[];
  /** wechselt den aktiven Haushalt (je Gerät gemerkt) */
  switchHousehold: (householdId: string) => void;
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

/** Alles, was nach dem Start feststeht; Haushalt und Rolle kommen live dazu. */
type BaseValue = Omit<DataContextValue, 'householdId' | 'role' | 'canWrite' | 'households' | 'switchHousehold'>;

/** Tabellen mit der Spalte image_path (Migrationen 0007, 0010, 0023). Nur diese prüft das Löschen von Bildern. */
const IMAGE_TABLES = ['items', 'categories', 'storage_locations', 'recipes'];
/** Notizen nennen ihre Fotos im Text (0019) */
const TEXT_COLUMNS = { notes: 'body_md' };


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
  const [base, setBase] = useState<BaseValue | null>(null);
  const [preferred, setPreferred] = useState<string | null>(() => readActivePreference(userId));
  const [failure, setFailure] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    let stopScheduler: (() => void) | undefined;
    let signals: RealtimeSignals | undefined;
    let stopVisibility: (() => void) | undefined;

    const db = openDatabase(userId, tables);
    const engine = createSyncEngine({
      db,
      transport: createSupabaseTransport(getSupabase(), () =>
        ownAccessToken(userId, async () => (await getSupabase().auth.getSession()).data.session, needsCode),
      ),
      tables,
      getHouseholdIds: () => activeHouseholdIds(db, userId),
      // Haushalt verloren (gelöscht, entfernt)? Dann seine Daten vom Gerät räumen (docs/SYNC.md 4e)
      afterSuccess: async () => {
        await purgeLostHouseholds(db, tables, userId);
        // Der Abgleich wartet nicht darauf: Klappt es nicht, versucht es ein späterer Lauf
        cleanDeletedHouseholds(db, userId).catch((error: unknown) => reportError(error, 'Fotos eines gelöschten Haushalts'));
      },
    });
    const imageTables = IMAGE_TABLES.filter((name) => tables.some((t) => t.name === name));
    const textColumns = Object.fromEntries(Object.entries(TEXT_COLUMNS).filter(([name]) => tables.some((t) => t.name === name)));
    const fileTransport = createSupabaseFileTransport(getSupabase());
    const files = createFileSync({
      db,
      transport: {
        ...fileTransport,
        // Ohne Code sähe die Ablehnung wie ein Datenfehler aus, und das Foto käme erst nach langer Wartezeit an
        upload: async (path, data, type) => {
          await assertSecondFactor(getSupabase());
          await fileTransport.upload(path, data, type);
        },
      },
      imageTables,
      textColumns,
      // Ohne Code würde der Server beim Löschen still nichts tun, und die Datei bliebe liegen: vorher nachfragen
      referencedOnServer: async (path) => {
        await assertSecondFactor(getSupabase());
        return referenced(path);
      },
    });
    const referenced = createSupabaseReferenceCheck(getSupabase(), imageTables, textColumns);
    const fileError = (error: unknown): FileRunResult => ({
      ok: false,
      uploaded: 0,
      removed: 0,
      errorKind: 'transient',
      error,
    });
    // Jeder Lauf: erst Bilder hochladen (damit eine Zeile möglichst nie vor ihrem Bild ankommt), dann Datenzeilen,
    // zuletzt nicht mehr gebrauchte Bilder löschen (der Server kennt dann den neuen Stand der Zeilen)
    // Nur die Sitzung DIESES Kontos zählt: In einem anderen Tab kann sich inzwischen ein anderes angemeldet haben
    const ownSessionStored = () => readStoredUser()?.id === userId;
    const runAll = async (options?: { manual?: boolean }): Promise<SyncRunResult> => {
      const problem = await sessionProblem({
        online: () => navigator.onLine,
        hasSession: async () => {
          const session = (await getSupabase().auth.getSession()).data.session;
          return session?.user.id === userId && !needsCode(session);
        },
        isStored: ownSessionStored,
      });
      if (problem) {
        const error = new TransportError(problem, problem);
        return { ok: false, uploaded: 0, downloaded: 0, conflicts: 0, errorKind: problem, error };
      }
      const uploadResult = await files.run({ deletes: false }).catch(fileError);
      const dropGuestData = () => purgeGuestData(db, tables, userId).catch((error: unknown) => reportError(error, 'Gast'));
      await dropGuestData();
      const result = await engine.sync(options);
      await dropGuestData();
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
          // Mitgliedschaften können sich mit jedem Lauf ändern (beigetreten, entfernt): Kanäle anpassen
          if (!cancelled && ownSessionStored() && document.visibilityState === 'visible') void signals?.refresh().catch(() => undefined);
          if (result.error) reportError(result.error, 'Sync');
          // Auf einem anderen Gerät wurde Zwei-Faktor eingeschaltet: Der Server hat diese Sitzung beendet; gleich nachfragen,
          // damit die App um eine neue Anmeldung bittet, statt bis zu einer Stunde still nicht abzugleichen
          if (!cancelled && isSecondFactorError(result.error) && ownSessionStored()) void refreshSession();
          return result;
        })
        .catch((error: unknown) => {
          if (!cancelled) reportError(error, 'Sync');
          status.set({ phase: 'waiting', lastErrorMessage: describe(error) });
          return { ok: false, uploaded: 0, downloaded: 0, conflicts: 0, errorKind: 'transient', error } as SyncRunResult;
        });
    };

    const logout = async () => {
      stopScheduler?.();
      stopVisibility?.();
      signals?.stop();
      markForWipe(userId);
      clearPendingReset();
      await leavePush(userId).catch((error: unknown) => reportError(error, 'Benachrichtigungen'));
      // Erst abmelden (die Oberfläche wechselt zur Anmeldeseite und gibt die Datenbank frei),
      // dann die lokalen Daten dieses Kontos löschen.
      const signedOut = await signOutThisDevice();
      db.close();
      // Inzwischen dasselbe Konto neu angemeldet? Dann gehören die lokalen Daten schon zur neuen Sitzung
      if (readStoredUser()?.id !== userId) await wipeDevice(userId);
      if (!signedOut) window.location.reload();
    };

    // Konto auf einem anderen Gerät gelöscht? Dann auch hier alles löschen, auch nicht Übertragenes: Es kann
    // nirgends mehr ankommen. Geprüft beim Start und beim Zurückkehren in die App (docs/SYNC.md, Abschnitt 8)
    const leaveIfGone = async () => {
      if (!ownSessionStored() || !(await isAccountGone()) || cancelled || !ownSessionStored()) return;
      setLoginNotice('gone');
      await logout();
    };
    const checkAccount = () => void leaveIfGone().catch((error: unknown) => reportError(error, 'Konto'));
    checkAccount();

    // Lokale Daten dauerhaft behalten (nur angemeldet: vorher gibt es nichts zu schützen)
    void requestPersistentStorage();

    (async () => {
      const lastSuccess = (await db._sync_state.toArray())
        .map((s) => s.last_success_at)
        .filter((v): v is string => Boolean(v))
        .sort()
        .pop();
      status.set({ lastSuccessAt: lastSuccess ?? null });

      await ensurePersonalHousehold({
        db,
        userId,
        email,
        pull: () => (navigator.onLine ? track(runAll({ manual: true })) : Promise.resolve()),
      });
      if (cancelled) return;
      stopScheduler = startSyncScheduler({ sync: runAll }, (run) => void track(run));

      // Realtime: Änderungen anderer stoßen sofort einen Sync an (docs/SYNC.md 9). Nur solange sichtbar.
      signals = createRealtimeSignals({
        adapter: createSupabaseSignalAdapter(getSupabase()),
        getHouseholdIds: () => activeHouseholdIds(db, userId),
        onSignal: () => void track(runAll()),
      });
      const onVisibility = () => {
        if (document.visibilityState === 'visible') {
          if (ownSessionStored()) void signals?.refresh().catch(() => undefined);
        } else signals?.pause();
      };
      const onReturn = () => {
        onVisibility();
        if (document.visibilityState === 'visible') checkAccount();
      };
      document.addEventListener('visibilitychange', onReturn);
      stopVisibility = () => document.removeEventListener('visibilitychange', onReturn);
      onVisibility();

      setBase({
        db,
        userId,
        email,
        tables,
        status,
        files,
        syncNow: () => track(runAll({ manual: true })),
        logout,
      });
    })().catch((error: unknown) => {
      if (cancelled) return;
      reportError(error, 'Start');
      setFailure(toUserMessage(error));
    });

    return () => {
      cancelled = true;
      stopScheduler?.();
      stopVisibility?.();
      signals?.stop();
      db.close();
      setBase(null);
    };
  }, [userId, email, tables]);

  const households = useLiveQuery(() => (base ? myHouseholds(base.db, userId) : undefined), [base, userId]);
  const personalId = personalHouseholdId(userId);
  const active = households ? pickActive(households, preferred) : null;

  // Gewählter Haushalt ist weg (gelöscht oder entfernt): einmal Bescheid geben, zurück zum persönlichen
  // (Nur für Haushalte, die in dieser Sitzung schon da waren: Ein gerade angelegter ist evtl. noch nicht geladen.)
  const announced = useRef<string | null>(null);
  const seen = useRef(new Set<string>());
  useEffect(() => {
    for (const h of households ?? []) seen.current.add(h.id);
    if (!households || !preferred || preferred === personalId) return;
    if (households.some((h) => h.id === preferred)) return;
    if (!seen.current.has(preferred) || announced.current === preferred) return;
    announced.current = preferred;
    writeActivePreference(userId, personalId);
    setPreferred(personalId);
    notify.important(t('households.lost'));
  }, [households, preferred, personalId, userId]);

  // Sicherheitsnetz: Versucht eine Stelle ohne eigene Fehleranzeige als Gast zu speichern, trotzdem Bescheid geben
  useEffect(() => {
    const onRejection = (event: PromiseRejectionEvent) => {
      if (event.reason instanceof AppError && event.reason.textKey === 'guest.readOnly') {
        event.preventDefault();
        notify.important(t('guest.readOnly'));
      }
    };
    window.addEventListener('unhandledrejection', onRejection);
    return () => window.removeEventListener('unhandledrejection', onRejection);
  }, []);

  const switchHousehold = useCallback(
    (householdId: string) => {
      writeActivePreference(userId, householdId);
      setPreferred(householdId);
    },
    [userId],
  );

  const value = useMemo<DataContextValue | null>(() => {
    if (!base || !households) return null;
    return {
      ...base,
      householdId: active?.id ?? personalId,
      role: active?.role ?? 'owner',
      canWrite: (active?.role ?? 'owner') !== 'guest',
      households,
      switchHousehold,
    };
  }, [base, households, active?.id, active?.role, personalId, switchHousehold]);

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
