import type { SupabaseClient } from '@supabase/supabase-js';
import { createTemporaryClient, getSupabase } from '@/shared/supabase/client';
import { authFail, noAnswer, readable } from './password';
import { activeFactors, adopt, verifyWithAny } from './secondFactor';

/**
 * „Passwort vergessen“ (docs/ARCHITEKTUR.md §7): Code per E-Mail, mit Zwei-Faktor zusätzlich deren Code, dann das neue
 * Passwort. Alles läuft in einem vorläufigen Client; erst wenn das neue Passwort gilt, bekommt dieses Gerät die Anmeldung.
 */

/** So lange gilt der Code (muss zur Einstellung in Supabase passen, docs/EINRICHTUNG.md) */
export const RESET_CODE_MS = 15 * 60_000;
/** Der Server schickt je Person höchstens einen Code pro Minute */
export const RESET_WAIT_MS = 60_000;

const STORAGE_KEY = 'homebase.passwordReset';

/** Damit die Code-Seite noch da ist, wenn iOS die App beim Wechsel ins Postfach neu lädt. Nie der Code oder ein Passwort. */
export type PendingReset = { email: string; sentAt: number; /** Der Code ist schon eingetippt und damit verbraucht */ used?: boolean };

export function readPendingReset(now = Date.now()): PendingReset | null {
  try {
    const value = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as Partial<PendingReset> | null;
    if (typeof value?.email !== 'string' || typeof value.sentAt !== 'number') return null;
    if (value.sentAt > now || now - value.sentAt >= RESET_CODE_MS) {
      clearPendingReset(); // die Adresse nicht länger als nötig behalten
      return null;
    }
    return { email: value.email, sentAt: value.sentAt, ...(value.used === true ? { used: true } : {}) };
  } catch {
    return null;
  }
}

function remember(value: PendingReset | null): void {
  try {
    if (value) localStorage.setItem(STORAGE_KEY, JSON.stringify(value));
    else localStorage.removeItem(STORAGE_KEY);
  } catch {
    // ohne Speicher muss man nach einem Neuladen von vorn anfangen
  }
}

export const clearPendingReset = (): void => remember(null);

/** Diese Fehler gibt es unabhängig vom Konto. Alle anderen (Sperre je Person, Fehler beim Versenden) verraten, dass es das Konto gibt */
const isSameForAll = (error: { code?: string; status?: number }) =>
  error.code === 'over_request_rate_limit' || error.code === 'validation_failed';

/** Fordert einen Code an. Ob es das Konto gibt, erfährt man hier nicht. */
export async function requestResetCode(email: string): Promise<PendingReset> {
  if (!navigator.onLine) throw authFail('offline');
  const { error } = await createTemporaryClient().auth.resetPasswordForEmail(email);
  if (error && ((noAnswer(error) && !error.status) || isSameForAll(error))) throw readable(error);
  const pending = { email, sentAt: Date.now() };
  remember(pending);
  return pending;
}

export type ResetStep = {
  /** Es fehlt noch der Code der Authenticator-App */
  needsCode: boolean;
  submitCode(code: string): Promise<void>;
  /** Setzt das neue Passwort und meldet dieses Gerät damit an */
  save(password: string): Promise<{ othersSignedOut: boolean }>;
  /** Abbrechen: die vorläufige Anmeldung wieder beenden */
  cancel(): void;
};

const signedInUser = async () => (await getSupabase().auth.getSession()).data.session?.user.id;

/** Prüft den Code aus der E-Mail. `userId`: nur für dieses Konto (wenn auf dem Gerät schon jemand angemeldet ist) */
export async function openReset(pending: PendingReset, code: string, userId?: string): Promise<ResetStep> {
  if (!navigator.onLine) throw authFail('offline');
  const client = createTemporaryClient();
  const { data, error } = await client.auth.verifyOtp({ email: pending.email, token: code, type: 'recovery' });
  if (error) throw error.code === 'otp_expired' ? authFail('reset_code') : readable(error);
  const cancel = () => void client.auth.signOut({ scope: 'local' }).catch(() => undefined);
  if (!data.user || (userId && data.user.id !== userId)) {
    cancel();
    throw authFail('session_not_found');
  }
  remember({ ...pending, used: true });
  const [account, before] = [data.user.id, await signedInUser()];
  // In einem anderen Tab kann sich inzwischen jemand anderes angemeldet haben: dessen Anmeldung nie ersetzen
  const checkDevice = async () => {
    const now = await signedInUser();
    if (now && now !== account && now !== before) throw authFail('reset_other_user');
  };
  const factors = activeFactors(data.user.factors);
  return {
    needsCode: factors.length > 0,
    submitCode: (secondCode) => verifyWithAny(client, factors, secondCode),
    save: createSave(client, checkDevice),
    cancel,
  };
}

function createSave(client: SupabaseClient, checkDevice: () => Promise<void>): ResetStep['save'] {
  let saved = false;
  /** Beim letzten Versuch kam keine Antwort: Vielleicht gilt das neue Passwort schon */
  let unknown: string | null = null;
  return async (password) => {
    if (!navigator.onLine) throw authFail('offline');
    if (!saved) {
      await checkDevice();
      const { error } = await client.auth.updateUser({ password });
      if (error && noAnswer(error)) {
        unknown = password;
        throw authFail('reset_unknown');
      }
      if (error && !(error.code === 'same_password' && unknown === password)) throw error;
      saved = true;
      clearPendingReset();
    }
    const others = await client.auth.signOut({ scope: 'others' }).catch(() => ({ error: true }));
    try {
      const { data, error } = await client.auth.getSession();
      if (error || !data.session) throw authFail('session_not_found');
      await checkDevice();
      await adopt(data.session);
    } catch {
      throw authFail('reset_sign_in');
    }
    return { othersSignedOut: !others.error };
  };
}
