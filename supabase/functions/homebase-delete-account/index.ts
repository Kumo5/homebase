// =====================================================================================================
// Serverfunktion homebase-delete-account (Phase 7e): löscht das EIGENE Konto endgültig.
//
// Läuft bei Supabase (Edge Function, Deno), veröffentlicht mit verify_jwt = false: Die Funktion prüft die
// Anmeldung selbst beim Auth-Server (getUser), nicht nur die Signatur. Der Service-Role-Schlüssel steht dort
// automatisch als Umgebungsvariable bereit und kommt NIE ins Projekt oder in den Browser.
//
// Welches Konto gelöscht wird, ergibt sich nur aus der Anmeldung, nie aus einer Eingabe.
//
// Ablauf:
//   1. Anmeldung prüfen, dann das Passwort (als erneute Anmeldung mit derselben Adresse) und, wenn das Konto einen
//      zweiten Faktor hat, den Code der Authenticator-App. Der Code wird immer verlangt, auch wenn die Sitzung ihn
//      beim Anmelden schon hatte.
//   2. homebase.account_deletion_files: Sperre prüfen (einziger Eigentümer?) und Dateien nennen (0015).
//   3. Fotos der Haushalte löschen, die verschwinden. Fotos in gemeinsamen Haushalten bleiben.
//   4. homebase.delete_account: Daten und Konto in einer Transaktion löschen (ganz oder gar nicht).
//
// Bricht es in 3 oder 4 ab, besteht das Konto weiter und ein neuer Versuch ist jederzeit möglich:
// {error: 'incomplete'} = angefangen (Fotos können schon weg sein), {error: 'server_error'} = nichts passiert.
// {error: 'last_owner'} = gesperrt; kommt in letzter Sekunde jemand dazu, können Fotos ebenfalls schon weg sein.
// {error: 'code_required' | 'wrong_code'} = zweiter Faktor fehlt oder stimmt nicht, nichts passiert.
// {error: 'account_gone'} = Konto gibt es nicht mehr (z. B. Antwort des ersten Versuchs verloren gegangen).
// =====================================================================================================
import { createClient, type Factor, type SupabaseClient, type User } from 'npm:@supabase/supabase-js@2';

const ALLOWED_ORIGINS = ['https://kumo5.github.io', 'http://localhost:5173', 'http://localhost:4173'];
const BUCKET = 'homebase-files';
const CHUNK = 100;

function corsHeaders(origin: string | null): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': origin && ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0]!,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  };
}

function reply(origin: string | null, status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(origin), 'Content-Type': 'application/json' },
  });
}

/** Löscht Dateien in Paketen. Schon fehlende Dateien sind kein Fehler (zweiter Versuch). */
async function removeFiles(admin: SupabaseClient, paths: string[]): Promise<boolean> {
  for (let i = 0; i < paths.length; i += CHUNK) {
    const { error } = await admin.storage.from(BUCKET).remove(paths.slice(i, i + CHUNK));
    if (error) {
      console.error('Dateien löschen', error.message);
      return false;
    }
  }
  return true;
}

/**
 * Zweiter Faktor. `login` ist gerade mit dem Passwort angemeldet, `code` kommt aus der App.
 * Zählt dieselben Faktoren wie homebase_private.second_factor_ok (0022): bestätigt, keine Ersatzcodes.
 * null = in Ordnung (oder keiner eingerichtet), sonst Status und Fehler.
 */
async function secondFactorProblem(
  admin: SupabaseClient,
  login: SupabaseClient,
  user: User,
  code: string,
): Promise<[number, string] | null> {
  // Die Liste kommt vom Server-Zugang, nicht aus der Eingabe. Lässt sie sich nicht lesen, wird nicht gelöscht
  const list = await admin.auth.admin.mfa.listFactors({ userId: user.id });
  // Ohne Faktoren kann der Auth-Server null statt einer leeren Liste schicken. Alles andere gilt als nicht lesbar
  const raw: unknown = list.data?.factors;
  const listed = raw === null && !list.error ? [] : raw;
  if (list.error || !Array.isArray(listed)) {
    console.error('Faktoren lesen', list.error?.message ?? 'unerwartete Antwort');
    return [500, 'server_error'];
  }
  // Zur Sicherheit auch die Faktoren aus der Anmeldung eben: Nennt nur eine Quelle einen, zählt er
  const active = [...(listed as Factor[]), ...(user.factors ?? [])].filter(
    (f) => f.status === 'verified' && (f.factor_type as string) !== 'recovery_code',
  );
  const factors = [...new Map(active.map((f) => [f.id, f])).values()];
  if (!factors.length) return null;
  if (!code) return [400, 'code_required'];
  if (!/^\d{6}$/.test(code)) return [400, 'wrong_code'];
  // Mehrere Authenticator-Apps: Der Code passt nur zu einer davon
  for (const factor of factors.filter((f) => f.factor_type === 'totp')) {
    const { error } = await login.auth.mfa.challengeAndVerify({ factorId: factor.id, code });
    if (!error) return null;
    if (error.status === 429) return [429, 'too_many_attempts'];
    if (error.code !== 'mfa_verification_failed') {
      console.error('Code prüfen', error.message);
      return [500, 'server_error'];
    }
  }
  return [400, 'wrong_code'];
}

async function handle(req: Request, origin: string | null): Promise<Response> {
  const token = /^Bearer (.+)$/i.exec(req.headers.get('authorization') ?? '')?.[1];
  if (!token) return reply(origin, 401, { error: 'not_signed_in' });
  const body = (await req.json().catch(() => null)) as { password?: unknown; code?: unknown } | null;
  const password = typeof body?.password === 'string' ? body.password : '';
  if (!password || password.length > 200) return reply(origin, 400, { error: 'wrong_password' });

  const code = typeof body?.code === 'string' ? body.code : '';

  const url = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  if (!url || !serviceKey || !anonKey) {
    console.error('SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY oder SUPABASE_ANON_KEY fehlt');
    return reply(origin, 500, { error: 'server_error' });
  }
  const auth = { persistSession: false, autoRefreshToken: false };
  const admin = createClient(url, serviceKey, { auth, db: { schema: 'homebase' } });

  // 1) Wer fragt? Der Auth-Server kennt gelöschte Konten und beendete Sitzungen
  const who = await admin.auth.getUser(token);
  if (who.error || !who.data.user) {
    if (who.error?.code === 'user_not_found') return reply(origin, 410, { error: 'account_gone' });
    if (who.error?.status === 429) return reply(origin, 429, { error: 'too_many_attempts' });
    // Status 0 = Auth-Server nicht erreichbar: kein Grund, jemanden als abgemeldet zu behandeln
    if (who.error && (!who.error.status || who.error.status >= 500)) {
      console.error('getUser', who.error.message);
      return reply(origin, 500, { error: 'server_error' });
    }
    return reply(origin, 401, { error: 'not_signed_in' });
  }
  const user = who.data.user;
  if (!user.email) return reply(origin, 500, { error: 'server_error' });

  // Eigener Client: Die Anmeldung darf den Server-Client nicht auf Nutzer-Rechte umstellen
  const login = createClient(url, anonKey, { auth });
  const check = await login.auth.signInWithPassword({ email: user.email, password });
  if (check.error || check.data.user?.id !== user.id) {
    if (check.error?.status === 429) return reply(origin, 429, { error: 'too_many_attempts' });
    if (check.error?.code === 'invalid_credentials') return reply(origin, 400, { error: 'wrong_password' });
    console.error('Passwortprüfung', check.error?.message);
    return reply(origin, 500, { error: 'server_error' });
  }

  // Die Sitzung aus der Prüfung wieder beenden, falls das Konto am Ende bestehen bleibt
  const fail = async (status: number, error: string) => {
    await login.auth.signOut({ scope: 'local' }).catch(() => undefined);
    return reply(origin, status, { error });
  };

  const problem = await secondFactorProblem(admin, login, check.data.user, code).catch((error: unknown): [number, string] => {
    console.error('Zweiter Faktor', error instanceof Error ? error.message : error);
    return [500, 'server_error'];
  });
  if (problem) return await fail(...problem);

  // 2) Sperre und Dateien. Ab hier wurde noch nichts gelöscht
  const files = await admin.rpc('account_deletion_files', { p_user: user.id });
  if (files.error) {
    if (files.error.message === 'last_owner') return await fail(409, 'last_owner');
    console.error('account_deletion_files', files.error.message);
    return await fail(500, 'server_error');
  }

  // 3) und 4) Ab hier kann ein Abbruch Fotos gekostet haben
  try {
    if (!(await removeFiles(admin, files.data as string[]))) return await fail(500, 'incomplete');

    const done = await admin.rpc('delete_account', { p_user: user.id });
    if (done.error) {
      if (done.error.message === 'user_not_found') return reply(origin, 410, { error: 'account_gone' });
      // In den letzten Sekunden ist jemand beigetreten: den wahren Grund nennen
      if (done.error.message === 'last_owner') return await fail(409, 'last_owner');
      console.error('delete_account', done.error.message);
      return await fail(500, 'incomplete');
    }

    // Eben erst hochgeladene Reste. Das Konto ist schon weg, ein Fehler hier ändert daran nichts
    const rest = done.data as string[];
    const cleaned = await removeFiles(admin, rest).catch(() => false);
    if (!cleaned) console.error('DATEIEN NICHT ENTFERNT – bitte im Storage löschen:', rest.join(', '));
    return reply(origin, 200, { ok: true });
  } catch (error) {
    console.error('homebase-delete-account', error instanceof Error ? error.message : error);
    return await fail(500, 'incomplete');
  }
}

Deno.serve(async (req) => {
  const origin = req.headers.get('origin');
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders(origin) });
  if (req.method !== 'POST') return reply(origin, 405, { error: 'method_not_allowed' });
  if (origin && !ALLOWED_ORIGINS.includes(origin)) return reply(origin, 403, { error: 'origin_not_allowed' });
  try {
    return await handle(req, origin);
  } catch (error) {
    console.error('homebase-delete-account', error instanceof Error ? error.message : error);
    return reply(origin, 500, { error: 'server_error' });
  }
});
