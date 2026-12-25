import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { reportError } from '@/shared/errors/errors';
import { AUTH_STORAGE_KEY, getSupabase, isSupabaseConfigured } from '@/shared/supabase/client';
import { needsCode } from './secondFactor';
import { finishPendingWipes, readLastUser, rememberSignIn, subscribeLoginNotice } from './deviceCleanup';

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
  /**
   * Sitzung ungültig oder abgelaufen, ohne dass sich jemand abgemeldet hat: Die App läuft mit den lokalen Daten
   * weiter, gleicht aber erst nach einer neuen Anmeldung wieder ab (deviceCleanup.ts).
   */
  expired?: boolean;
};

/**
 * Gespeicherte Sitzung lesen, ohne Netz. So startet die App offline sofort angemeldet.
 * Fehlt ihr der Code der Zwei-Faktor-Anmeldung, zählt sie nicht: Der Server würde alles ablehnen (secondFactor.ts).
 */
export function readStoredUser(storage: Pick<Storage, 'getItem'> = localStorage): AuthUser | null {
  try {
    const raw = storage.getItem(AUTH_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { access_token?: unknown; user?: { id?: unknown; email?: unknown; factors?: unknown } };
    const user = parsed.user;
    if (!user || typeof user.id !== 'string' || needsCode(parsed)) return null;
    return { id: user.id, email: typeof user.email === 'string' ? user.email : null };
  } catch {
    return null;
  }
}

/** Zustand ohne gültige Sitzung: weiter mit den lokalen Daten oder, nach bewusstem Abmelden, zur Anmeldeseite */
export function stateWithoutSession(): AuthState {
  const user = readLastUser();
  return user ? { status: 'signedIn', user, expired: true } : { status: 'signedOut', user: null };
}

/**
 * Nach jedem Wechsel des Zustands: angemeldetes Konto merken und Löschen nachholen, das nach einem bewussten Abmelden
 * unterbrochen wurde. Auch dann, wenn inzwischen ein anderes Konto da ist; nie für das gerade angemeldete.
 */
export async function settleDevice(state: AuthState, storedId: () => string | null): Promise<void> {
  if (state.status !== 'signedIn' && state.status !== 'signedOut') return;
  if (state.user && !state.expired) rememberSignIn(state.user);
  await finishPendingWipes(storedId);
}

function initialState(): AuthState {
  if (!isSupabaseConfigured()) return { status: 'unconfigured', user: null };
  const stored = readStoredUser();
  if (stored) return { status: 'signedIn', user: stored };
  const rest = stateWithoutSession();
  return rest.expired ? rest : { status: 'loading', user: null };
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>(initialState);

  useEffect(() => {
    if (!isSupabaseConfigured()) return;
    const { data } = getSupabase().auth.onAuthStateChange((event, session) => {
      // Achtung: hier keine weiteren Supabase-Aufrufe abwarten (supabase-js würde blockieren).
      if (session?.user && !needsCode(session)) {
        const user = { id: session.user.id, email: session.user.email ?? null };
        setState((prev) =>
          prev.status === 'signedIn' && !prev.expired && prev.user?.id === user.id && prev.user.email === user.email
            ? prev
            : { status: 'signedIn', user },
        );
      } else if (event === 'SIGNED_OUT' || !readStoredUser()) {
        // Ohne Netz kann die Sitzung nicht erneuert werden – solange sie gespeichert ist, bleibt man angemeldet.
        setState(stateWithoutSession());
      }
    });
    return () => data.subscription.unsubscribe();
  }, []);

  // Sitzung abgelaufen und das Konto wird bewusst abgemeldet oder entfernt (auch in einem anderen Tab)
  useEffect(
    () =>
      subscribeLoginNotice(() =>
        setState((prev) => (prev.expired && readLastUser()?.id !== prev.user?.id ? stateWithoutSession() : prev)),
      ),
    [],
  );

  useEffect(() => {
    settleDevice(state, () => readStoredUser()?.id ?? null).catch((error: unknown) => reportError(error, 'Aufräumen'));
  }, [state]);

  return <AuthContext.Provider value={state}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth außerhalb von AuthProvider');
  return value;
}
