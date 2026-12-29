import { t, type TextKey } from '@/shared/i18n';
import { own } from '@/shared/lib/own';
import { AUTH_STORAGE_KEY, getSupabase } from '@/shared/supabase/client';

/**
 * Registrieren, Abmelden und Fehlermeldungen (E-Mail + Passwort, kein Magic Link). Anmelden: secondFactor.ts.
 * Fehler werden in verständliche deutsche Meldungen übersetzt (authErrorMessage).
 */

/** Adresse, zu der der Bestätigungslink aus der E-Mail zurückführt (muss in Supabase erlaubt sein). */
export function appUrl(): string {
  return `${window.location.origin}${import.meta.env.BASE_URL}`;
}

export async function signUp(email: string, password: string): Promise<void> {
  const { error } = await getSupabase().auth.signUp({
    email,
    password,
    options: { emailRedirectTo: appUrl() },
  });
  if (error) throw error;
}

/**
 * Gibt es das Konto noch? true nur bei ausdrücklicher Antwort des Servers (auf einem anderen Gerät gelöscht).
 * Ohne Netz oder bei jedem anderen Fehler: false.
 */
export async function isAccountGone(): Promise<boolean> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return false;
  try {
    const { error } = await getSupabase().auth.getUser();
    return error?.code === 'user_not_found';
  } catch {
    return false;
  }
}

/**
 * Meldet nur dieses Gerät ab. Klappt das ohne Internet nicht, wird die gespeicherte Sitzung trotzdem
 * entfernt – Abmelden muss immer funktionieren. Rückgabe false: Seite danach neu laden.
 */
export async function signOutThisDevice(): Promise<boolean> {
  const before = localStorage.getItem(AUTH_STORAGE_KEY);
  try {
    const { error } = await getSupabase().auth.signOut({ scope: 'local' });
    if (!error) return true;
  } catch {
    // fällt unten durch
  }
  // Nur die alte Sitzung entfernen: Während des Wartens kann sich schon jemand neu angemeldet haben
  if (localStorage.getItem(AUTH_STORAGE_KEY) === before) localStorage.removeItem(AUTH_STORAGE_KEY);
  return false;
}

const CODE_TO_TEXT: Record<string, TextKey> = {
  invalid_credentials: 'auth.error.invalidCredentials',
  email_not_confirmed: 'auth.error.emailNotConfirmed',
  signup_disabled: 'auth.error.signupDisabled',
  email_provider_disabled: 'auth.error.signupDisabled',
  user_already_exists: 'auth.error.userExists',
  email_exists: 'auth.error.userExists',
  over_email_send_rate_limit: 'auth.error.rateLimit',
  over_request_rate_limit: 'auth.error.rateLimit',
  weak_password: 'auth.error.weakPassword',
  email_address_invalid: 'validation.email',
  offline: 'auth.error.noConnection',
  server_unavailable: 'auth.error.serverUnavailable',
  password_unknown: 'auth.error.passwordUnknown',
  same_password: 'auth.error.samePassword',
  session_not_found: 'auth.error.sessionExpired',
  session_expired: 'auth.error.sessionExpired',
  refresh_token_not_found: 'auth.error.sessionExpired',
  refresh_token_already_used: 'auth.error.sessionExpired',
  bad_jwt: 'auth.error.sessionExpired',
  no_authorization: 'auth.error.sessionExpired',
  insufficient_aal: 'auth.error.sessionExpired',
  mfa_verification_failed: 'auth.error.wrongCode',
  mfa_verification_rejected: 'auth.error.wrongCode',
  mfa_challenge_expired: 'auth.error.wrongCode',
  two_factor_unknown: 'twoFactor.error.unknown',
  mfa_factor_name_conflict: 'twoFactor.error.name',
  too_many_enrolled_mfa_factors: 'twoFactor.error.tooMany',
  mfa_totp_enroll_not_enabled: 'twoFactor.error.disabled',
  mfa_totp_verify_not_enabled: 'twoFactor.error.disabled',
  reset_code: 'auth.error.resetCode',
  reset_unknown: 'auth.error.resetUnknown',
  reset_other_user: 'auth.error.resetOtherUser',
  reset_sign_in: 'auth.error.resetSignIn',
  reauthentication_needed: 'auth.error.reauthenticate',
};

/** Deutsche Meldung für einen Fehler beim Anmelden/Registrieren. */
export function authErrorMessage(error: unknown): string {
  const e = (error ?? {}) as { code?: unknown; status?: unknown; name?: unknown; message?: unknown };
  const code = typeof e.code === 'string' ? e.code : undefined;
  const known = own(CODE_TO_TEXT, code);
  if (known) return t(known);
  if (e.name === 'AuthSessionMissingError') return t('auth.error.sessionExpired');

  const message = typeof e.message === 'string' ? e.message : '';
  if (e.name === 'AuthRetryableFetchError' || e.status === 0 || /failed to fetch|network/i.test(message)) {
    return t('auth.error.offline');
  }
  if (e.status === 429) return t('auth.error.rateLimit');
  return t('error.unknown');
}

/**
 * Sitzung erneuern (z. B. wenn der Sync „Sitzung abgelaufen“ meldet). Vorher den Server fragen, ob es sie noch gibt:
 * Nur dann entfernt supabase-js eine beendete Sitzung sofort. Scheitert allein das Erneuern, behält es sie, bis der
 * Zugang abläuft (bis zu 1 Stunde), und die App könnte nicht um eine neue Anmeldung bitten. Ist sie endgültig ungültig,
 * meldet supabase-js die Abmeldung und die App wechselt von selbst zur Anmeldeseite.
 * Ohne Netz passiert nichts – dann einfach später erneut.
 */
export async function refreshSession(): Promise<void> {
  try {
    const { auth } = getSupabase();
    await auth.getUser();
    if ((await auth.getSession()).data.session) await auth.refreshSession();
  } catch {
    // bewusst still: der nächste Sync-Lauf zeigt den Zustand weiter an
  }
}

export type JoinSignupInput = {
  code: string;
  email: string;
  emailRepeat: string;
  password: string;
  displayName: string;
};

/**
 * Neues Konto über eine Einladung (Phase 7b). Die offene Registrierung bleibt gesperrt; die Serverfunktion
 * homebase-join prüft den Code, legt das Konto an und trägt es als Mitglied ein. Danach normal anmelden.
 * Fehler: Error mit `code` = Schlüssel der Serverfunktion (z. B. 'email_taken', 'too_many_attempts', 'offline').
 */
export async function signUpWithInvitation(input: JoinSignupInput): Promise<{ householdName: string | null }> {
  const fail = (code: string) => Object.assign(new Error(code), { code });
  let result;
  try {
    result = await getSupabase().functions.invoke<{ ok?: boolean; household_name?: string | null; error?: string }>(
      'homebase-join',
      {
        body: {
          code: input.code,
          email: input.email,
          email_repeat: input.emailRepeat,
          password: input.password,
          display_name: input.displayName,
        },
      },
    );
  } catch {
    throw fail('offline');
  }
  if (result.error) {
    const context = (result.error as { context?: unknown }).context;
    if (context instanceof Response) {
      const body = (await context.json().catch(() => null)) as { error?: unknown } | null;
      if (body && typeof body.error === 'string') throw fail(body.error);
      throw fail('server_error');
    }
    throw fail('offline');
  }
  if (!result.data?.ok) throw fail(result.data?.error ?? 'server_error');
  return { householdName: result.data.household_name ?? null };
}
