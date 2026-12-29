import type { Factor, SupabaseClient } from '@supabase/supabase-js';
import { AUTH_STORAGE_KEY, createTemporaryClient, getSupabase } from '@/shared/supabase/client';
import { classifyError } from '@/shared/sync/supabaseTransport';
import { TransportError } from '@/shared/sync/types';
import { refreshSession } from './auth';
import { authFail, checkPassword, noAnswer, readable } from './password';

/**
 * Zwei-Faktor-Anmeldung (Sicherheits-Block Teil 2, freiwillig je Konto). Den Code verlangt der Server (Migration 0022):
 * Ohne ihn gibt er nichts heraus. Die App sorgt dafür, dass es gar nicht erst so weit kommt:
 * - Anmelden läuft in einem vorläufigen Client; erst nach dem Code bekommt das Gerät die Sitzung (startSignIn).
 * - Eine gespeicherte Sitzung ohne Code zählt wie eine abgelaufene (needsCode): Die lokalen Daten bleiben benutzbar,
 *   die App bittet um eine neue Anmeldung.
 */

type SessionLike = { access_token?: unknown; user?: object | null };
type Tokens = { access_token: string; refresh_token: string };

/** Zählt wie der Server (homebase_private.second_factor_ok): bestätigt, Ersatzcodes allein zählen nicht */
export function activeFactors(factors: unknown): Factor[] {
  if (!Array.isArray(factors)) return [];
  return (factors as Factor[]).filter((f) => f?.status === 'verified' && f.factor_type !== 'recovery_code');
}

const factorsOf = (session: SessionLike | null | undefined) => (session?.user as { factors?: unknown } | null | undefined)?.factors;

function assuranceLevel(accessToken: unknown): string {
  try {
    const part = String(accessToken).split('.')[1] ?? '';
    const claims = JSON.parse(atob(part.replace(/-/g, '+').replace(/_/g, '/'))) as { aal?: unknown };
    return typeof claims.aal === 'string' ? claims.aal : 'aal1';
  } catch {
    return 'aal1';
  }
}

/** Zweiter Faktor eingerichtet, aber diese Sitzung wurde ohne Code angemeldet? */
export function needsCode(session: SessionLike | null | undefined): boolean {
  if (!session) return false;
  return activeFactors(factorsOf(session)).length > 0 && assuranceLevel(session.access_token) !== 'aal2';
}

/** Ist für das angemeldete Konto ein zweiter Faktor eingerichtet? Aus der gespeicherten Sitzung, geht auch offline */
export function secondFactorCount(storage: Pick<Storage, 'getItem'> = localStorage): number {
  try {
    const session = JSON.parse(storage.getItem(AUTH_STORAGE_KEY) ?? 'null') as SessionLike | null;
    return activeFactors(factorsOf(session)).length;
  } catch {
    return 0;
  }
}

/**
 * Fragt den Server, ob diese Sitzung noch genügt. Vor Schritten, bei denen der Server ohne Code nicht ablehnt, sondern
 * still nichts tut (Fotos löschen) oder wie bei einem Datenfehler ablehnt (Fotos hochladen). Wirft „auth“, wenn inzwischen auf einem anderen Gerät ein zweiter Faktor dazukam.
 */
export async function assertSecondFactor(client: SupabaseClient): Promise<void> {
  const session = (await client.auth.getSession()).data.session;
  const { data, error } = await client.auth.getUser();
  if (error) {
    const kind = classifyError(error.status ?? 0, error.code, error.message);
    throw new TransportError(kind === 'permanent' ? 'auth' : kind, error.message, { cause: error });
  }
  if (!session || needsCode({ access_token: session.access_token, user: data.user })) {
    throw new TransportError('auth', 'second_factor_required');
  }
}

/* ---------- Code prüfen ---------- */

/**
 * Der Code passt nur zu einer der eingerichteten Authenticator-Apps, welche das ist, muss niemand wissen: alle probieren.
 */
export async function verifyWithAny(client: SupabaseClient, factors: Factor[], code: string): Promise<void> {
  for (const factor of factors.filter((f) => f.factor_type === 'totp')) {
    const { error } = await client.auth.mfa.challengeAndVerify({ factorId: factor.id, code });
    if (!error) return;
    if (error.code !== 'mfa_verification_failed') throw readable(error);
  }
  throw authFail('mfa_verification_failed');
}

/* ---------- Anmelden ---------- */

export type CodeStep = {
  submit(code: string): Promise<void>;
  /** Abbrechen: die vorläufige Anmeldung wieder beenden */
  cancel(): void;
};

/** Übergibt die fertige Anmeldung an dieses Gerät. Ab hier gilt man als angemeldet (AuthProvider) */
export async function adopt({ access_token, refresh_token }: Tokens): Promise<void> {
  const { error } = await getSupabase().auth.setSession({ access_token, refresh_token });
  if (error) throw readable(error);
}

/**
 * Anmelden mit E-Mail und Passwort. null = fertig angemeldet. Sonst fehlt noch der Code; bis dahin ist auf diesem
 * Gerät niemand angemeldet und nichts gespeichert.
 */
export async function startSignIn(email: string, password: string): Promise<CodeStep | null> {
  const client = createTemporaryClient();
  const { data, error } = await client.auth.signInWithPassword({ email, password });
  if (error) throw error;
  const factors = activeFactors(data.user.factors);
  if (!factors.length) {
    await adopt(data.session);
    return null;
  }
  let verified = false;
  return {
    async submit(code) {
      // Scheiterte beim letzten Mal nur die Übergabe (Funkloch), gilt der Code weiter
      if (!verified) await verifyWithAny(client, factors, code);
      verified = true;
      const session = (await client.auth.getSession()).data.session;
      if (!session) throw authFail('session_not_found');
      await adopt(session);
    },
    cancel() {
      void client.auth.signOut({ scope: 'local' }).catch(() => undefined);
    },
  };
}

/* ---------- Einrichten und Entfernen (Einstellungen) ---------- */

export type Authenticator = { id: string; name: string; createdAt: string };

export async function listAuthenticators(): Promise<Authenticator[]> {
  if (!navigator.onLine) throw authFail('offline');
  const { data, error } = await getSupabase().auth.mfa.listFactors();
  if (error) throw readable(error);
  return activeFactors(data.all).map((f) => ({ id: f.id, name: f.friendly_name ?? '', createdAt: f.created_at }));
}

export type Enrollment = {
  /** Bild (data:-Adresse) */
  qrCode: string;
  /** derselbe Schlüssel zum Abtippen oder Kopieren */
  secret: string;
  /** otpauth://… öffnet auf dem Handy die Authenticator-App */
  uri: string;
  confirm(code: string): Promise<void>;
  cancel(): void;
};

/** data:-Adresse mit sauber verschlüsseltem Inhalt: „#“ im SVG würde das Bild sonst abschneiden */
export function qrDataUrl(qrCode: string): string {
  const svg = qrCode.replace(/^data:image\/svg\+xml;[^,]*,/, '');
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/** Schritt 1: Passwort prüfen und einen neuen, noch unbestätigten Faktor holen. Gesperrt wird erst mit `confirm`. */
export async function startEnrollment(email: string, password: string, name: string): Promise<Enrollment> {
  if (!navigator.onLine) throw authFail('offline');
  await checkPassword(email, password);
  const { mfa } = getSupabase().auth;
  // Reste abgebrochener Versuche: Sie blockieren sonst den Namen. Unbestätigte zählen nirgends
  const known = await mfa.listFactors();
  if (known.error) throw readable(known.error);
  for (const factor of known.data.all) if (factor.status === 'unverified') await mfa.unenroll({ factorId: factor.id });

  const { data, error } = await mfa.enroll({ factorType: 'totp', friendlyName: name, issuer: 'HOMEBASE' });
  if (error) throw readable(error);
  // Ging die Antwort auf den richtigen Code verloren, kann der Faktor schon gelten: nachsehen statt „fehlgeschlagen“
  let unknown = false;
  const isOn = async () => {
    const now = await mfa.listFactors();
    if (now.error) throw authFail('two_factor_unknown');
    if (!activeFactors(now.data.all).some((f) => f.id === data.id)) return false;
    await refreshSession();
    return true;
  };
  return {
    qrCode: qrDataUrl(data.totp.qr_code),
    secret: data.totp.secret,
    uri: data.totp.uri,
    async confirm(code) {
      if (unknown && (await isOn())) return;
      const challenge = await mfa.challenge({ factorId: data.id });
      if (challenge.error) throw readable(challenge.error);
      const { error: failed } = await mfa.verify({ factorId: data.id, challengeId: challenge.data.id, code });
      if (!failed) return;
      if (!noAnswer(failed)) throw readable(failed);
      unknown = true;
      if (!(await isOn())) throw authFail('two_factor_unknown');
    },
    cancel() {
      void mfa.unenroll({ factorId: data.id }).catch(() => undefined);
    },
  };
}

export async function removeAuthenticator(email: string, password: string, id: string): Promise<void> {
  if (!navigator.onLine) throw authFail('offline');
  await checkPassword(email, password);
  const { error } = await getSupabase().auth.mfa.unenroll({ factorId: id });
  // Schon weg: Beim ersten Versuch ging nur die Antwort verloren
  if (error && error.code !== 'mfa_factor_not_found') throw readable(error);
  // Sitzung erneuern, damit die App den neuen Stand kennt. Klappt das gerade nicht, holt sie es von selbst nach
  await refreshSession();
}

/** Der Server hat abgelehnt, weil der Code fehlt */
export const isSecondFactorError = (error: unknown): boolean => error instanceof Error && error.message === 'second_factor_required';
