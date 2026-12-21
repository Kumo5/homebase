import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { reportError } from '@/shared/errors/errors';
import { AUTH_STORAGE_KEY, getSupabase, isSupabaseConfigured } from '@/shared/supabase/client';
import { cleanUpAfterForcedSignOut, clearAfterSignIn, finishPendingWipes } from './deviceCleanup';

export type AuthUser = { id: string; email: string | null };

/**
 * - loading:      beim allerersten Start ohne gespeicherte Sitzung, bis Supabase geantwortet hat
 * - signedIn:     angemeldet (auch offline, solange eine gespeicherte Sitzung existiert)
 * - signedOut:    nicht angemeldet
 * - unconfigured: .env fehlt (Projekt-URL/Schlüssel nicht eingetragen)
 */
export type AuthState = {
  status: 'loading' | 'signedIn' | 'signedOut' | 'unconfigured';
  user: AuthUser | null;
};

/** Gespeicherte Sitzung lesen, ohne Netz. So startet die App offline sofort angemeldet. */
export function readStoredUser(storage: Pick<Storage, 'getItem'> = localStorage): AuthUser | null {
  try {
    const raw = storage.getItem(AUTH_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { user?: { id?: unknown; email?: unknown } };
    const user = parsed.user;
    if (!user || typeof user.id !== 'string') return null;
    return { id: user.id, email: typeof user.email === 'string' ? user.email : null };
  } catch {
    return null;
  }
}

function initialState(): AuthState {
  if (!isSupabaseConfigured()) return { status: 'unconfigured', user: null };
  const stored = readStoredUser();
  return stored ? { status: 'signedIn', user: stored } : { status: 'loading', user: null };
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>(initialState);

  useEffect(() => {
    if (!isSupabaseConfigured()) return;
    const { data } = getSupabase().auth.onAuthStateChange((event, session) => {
      // Achtung: hier keine weiteren Supabase-Aufrufe abwarten (supabase-js würde blockieren).
      if (session?.user) {
        const user = { id: session.user.id, email: session.user.email ?? null };
        setState((prev) =>
          prev.status === 'signedIn' && prev.user?.id === user.id && prev.user.email === user.email
            ? prev
            : { status: 'signedIn', user },
        );
      } else if (event === 'SIGNED_OUT' || !readStoredUser()) {
        // Ohne Netz kann die Sitzung nicht erneuert werden – solange sie gespeichert ist, bleibt man angemeldet.
        setState({ status: 'signedOut', user: null });
      }
    });
    return () => data.subscription.unsubscribe();
  }, []);

  // Endet die Anmeldung ohne Zutun des Nutzers, die lokalen Daten aufräumen (deviceCleanup.ts). Als Effekt,
  // weil der DataProvider seine Datenbank im selben Durchgang vorher schließt
  const lastUserId = useRef<string | null>(null);
  const signedInId = state.status === 'signedIn' ? (state.user?.id ?? null) : null;
  useEffect(() => {
    if (signedInId) {
      lastUserId.current = signedInId;
      clearAfterSignIn(signedInId);
      return;
    }
    const userId = lastUserId.current;
    lastUserId.current = null;
    void (async () => {
      if (userId) await cleanUpAfterForcedSignOut(userId, () => readStoredUser()?.id !== userId);
      // Löschen nachholen, das beim letzten Mal unterbrochen wurde
      await finishPendingWipes(() => readStoredUser()?.id ?? null);
    })().catch((error: unknown) => reportError(error, 'Aufräumen'));
  }, [signedInId]);

  return <AuthContext.Provider value={state}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth außerhalb von AuthProvider');
  return value;
}
