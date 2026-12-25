import { createTemporaryClient, getSupabase } from '@/shared/supabase/client';

/**
 * Passwort ändern und andere Geräte abmelden (Sicherheits-Block Teil 1, 2026-12-25).
 * Fehler: Error mit `code`, Texte in auth.ts (authErrorMessage).
 */
export const authFail = (code: string) => Object.assign(new Error(code), { code });

/** Keine Antwort (Netz weg) oder Server gestört: supabase-js meldet beides als AuthRetryableFetchError */
export const noAnswer = (error: unknown) => (error as { name?: unknown } | null)?.name === 'AuthRetryableFetchError';
export const readable = (error: unknown) => (noAnswer(error) ? authFail((error as { status?: number }).status ? 'server_unavailable' : 'offline') : error);

/**
 * Beendet alle Sitzungen dieses Kontos außer der hier. Andere Geräte behalten ihre lokalen Daten und bitten um eine
 * neue Anmeldung, sobald ihr Zugang abläuft (höchstens etwa 1 Stunde).
 */
export async function signOutOtherDevices(): Promise<void> {
  if (!navigator.onLine) throw authFail('offline');
  const { auth } = getSupabase();
  // signOut verschweigt eine ungültige Sitzung: erst nachsehen, sonst hieße es zu Unrecht „abgemeldet“
  const who = await auth.getUser();
  if (who.error) throw readable(who.error);
  const { error } = await auth.signOut({ scope: 'others' });
  if (error) throw readable(error);
}

/**
 * Prüft das Passwort des angemeldeten Kontos, ohne etwas zu ändern. Wirft, wenn es nicht stimmt.
 * Geprüft wird in einem getrennten Client ohne gespeicherte Sitzung: Eine Anmeldung im normalen Client würde die
 * Sitzung dieses Geräts ersetzen (mit Zwei-Faktor durch eine ohne Code).
 */
export async function checkPassword(email: string, password: string): Promise<void> {
  const check = createTemporaryClient().auth;
  const signedIn = await check.signInWithPassword({ email, password });
  if (signedIn.error) throw readable(signedIn.error);
  await check.signOut({ scope: 'local' }).catch(() => undefined);
  // Erst jetzt nachsehen, wer hier angemeldet ist: In einem anderen Tab kann inzwischen das Konto gewechselt haben
  const session = await getSupabase().auth.getSession();
  if (session.error) throw readable(session.error);
  if (session.data.session?.user.id !== signedIn.data.user.id) throw authFail('session_not_found');
}

/**
 * Prüft das bisherige Passwort, setzt das neue und meldet andere Geräte ab.
 * Rückgabe: ob die anderen Geräte sicher abgemeldet sind. Das neue Passwort gilt in jedem Fall.
 */
export async function changePassword(email: string, current: string, next: string): Promise<{ othersSignedOut: boolean }> {
  if (!navigator.onLine) throw authFail('offline');
  await checkPassword(email, current);
  const { error } = await getSupabase().auth.updateUser({ password: next, current_password: current });
  // Ohne Antwort ist offen, ob der Server das neue Passwort schon übernommen hat
  if (error) throw noAnswer(error) ? authFail('password_unknown') : error;
  try {
    await signOutOtherDevices();
    return { othersSignedOut: true };
  } catch {
    return { othersSignedOut: false };
  }
}
