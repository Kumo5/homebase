// =====================================================================================================
// Serverfunktion homebase-clean-household: entfernt die Fotos eines Haushalts, der schon GELÖSCHT ist.
//
// Läuft bei Supabase (Edge Function, Deno), veröffentlicht mit verify_jwt = false: Die Funktion prüft die Anmeldung
// selbst beim Auth-Server (getUser). Der Service-Role-Schlüssel steht dort automatisch als Umgebungsvariable bereit
// und kommt NIE ins Projekt oder in den Browser.
//
// Die App ruft sie nach homebase.delete_household auf. Welche Dateien weg dürfen, entscheidet allein die Datenbank
// (household_deletion_files, 0023): nur, wenn der Haushalt gelöscht ist und die angemeldete Person dabei Eigentümer war.
// Wer fragt, kommt nur aus der geprüften Anmeldung, nie aus der Anfrage. Hat das Konto einen zweiten Faktor, muss die
// Sitzung ihn beim Anmelden bestätigt haben („aal2“), dieselbe Regel wie bei Daten und Fotos (0022).
// An bestehende Haushalte kommt diese Funktion nie. Die App ruft sie nur für eben gelöschte auf, nie rückwirkend.
//
// Beliebig oft wiederholbar: Was schon weg ist, stört nicht. {error: 'incomplete'} = später noch einmal versuchen.
// =====================================================================================================
import { createClient, type Factor, type SupabaseClient, type User } from 'npm:@supabase/supabase-js@2';

const ALLOWED_ORIGINS = ['https://kumo5.github.io', 'http://localhost:5173', 'http://localhost:4173'];
const BUCKET = 'homebase-files';
const CHUNK = 100;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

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

/** Stufe der Anmeldung aus dem Token. Erst aufrufen, NACHDEM der Auth-Server das Token geprüft hat (getUser) */
function assuranceLevel(token: string): string {
  try {
    const part = token.split('.')[1]!.replace(/-/g, '+').replace(/_/g, '/');
    const claims = JSON.parse(atob(part.padEnd(Math.ceil(part.length / 4) * 4, '='))) as { aal?: unknown };
    return typeof claims.aal === 'string' ? claims.aal : 'aal1';
  } catch {
    return 'aal1';
  }
}

/** Wie homebase_private.second_factor_ok (0022): bestätigte Faktoren zählen, Ersatzcodes nicht. Unlesbar = nichts löschen */
async function secondFactorProblem(admin: SupabaseClient, user: User, token: string): Promise<[number, string] | null> {
  if (assuranceLevel(token) === 'aal2') return null;
  const list = await admin.auth.admin.mfa.listFactors({ userId: user.id });
  // Ohne Faktoren kann der Auth-Server null statt einer leeren Liste schicken. Alles andere gilt als nicht lesbar
  const raw: unknown = list.data?.factors;
  const listed = raw === null && !list.error ? [] : raw;
  if (list.error || !Array.isArray(listed)) {
    console.error('Faktoren lesen', list.error?.message ?? 'unerwartete Antwort');
    return [500, 'server_error'];
  }
  const active = [...(listed as Factor[]), ...(user.factors ?? [])].some(
    (f) => f.status === 'verified' && (f.factor_type as string) !== 'recovery_code',
  );
  return active ? [403, 'second_factor_required'] : null;
}

async function handle(req: Request, origin: string | null): Promise<Response> {
  const token = /^Bearer (.+)$/i.exec(req.headers.get('authorization') ?? '')?.[1];
  if (!token) return reply(origin, 401, { error: 'not_signed_in' });
  const body = (await req.json().catch(() => null)) as { household_id?: unknown } | null;
  const id = typeof body?.household_id === 'string' ? body.household_id : '';
  if (!UUID.test(id)) return reply(origin, 400, { error: 'invalid_household' });

  const url = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !serviceKey) {
    console.error('SUPABASE_URL oder SUPABASE_SERVICE_ROLE_KEY fehlt');
    return reply(origin, 500, { error: 'server_error' });
  }
  const admin = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    db: { schema: 'homebase' },
  });

  const who = await admin.auth.getUser(token);
  if (who.error || !who.data.user) {
    // Status 0 = Auth-Server nicht erreichbar: kein Grund, jemanden als abgemeldet zu behandeln
    if (who.error && (!who.error.status || who.error.status === 429 || who.error.status >= 500)) {
      console.error('getUser', who.error.message);
      return reply(origin, 500, { error: 'server_error' });
    }
    return reply(origin, 401, { error: 'not_signed_in' });
  }

  const problem = await secondFactorProblem(admin, who.data.user, token);
  if (problem) return reply(origin, problem[0], { error: problem[1] });

  const files = await admin.rpc('household_deletion_files', { p_id: id, p_user: who.data.user.id });
  if (files.error) {
    if (files.error.message === 'not_allowed') return reply(origin, 403, { error: 'not_allowed' });
    console.error('household_deletion_files', files.error.message);
    return reply(origin, 500, { error: 'server_error' });
  }

  // Zweite Sicherung: nie etwas außerhalb des Ordners dieses Haushalts
  const paths = (files.data as string[]).filter((path) => path.startsWith(`${id}/`));
  for (let i = 0; i < paths.length; i += CHUNK) {
    const { error } = await admin.storage.from(BUCKET).remove(paths.slice(i, i + CHUNK));
    if (error) {
      console.error('Dateien löschen', error.message);
      return reply(origin, 500, { error: 'incomplete' });
    }
  }
  return reply(origin, 200, { ok: true });
}

Deno.serve(async (req) => {
  const origin = req.headers.get('origin');
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders(origin) });
  if (req.method !== 'POST') return reply(origin, 405, { error: 'method_not_allowed' });
  if (origin && !ALLOWED_ORIGINS.includes(origin)) return reply(origin, 403, { error: 'origin_not_allowed' });
  try {
    return await handle(req, origin);
  } catch (error) {
    console.error('homebase-clean-household', error instanceof Error ? error.message : error);
    return reply(origin, 500, { error: 'server_error' });
  }
});
