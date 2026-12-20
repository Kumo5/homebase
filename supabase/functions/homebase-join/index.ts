// =====================================================================================================
// Serverfunktion homebase-join (Phase 7b): Eingeladene legen ein neues Konto an, obwohl die offene
// Registrierung gesperrt ist.
//
// Läuft bei Supabase (Edge Function, Deno), veröffentlicht mit verify_jwt = false (Aufrufer haben noch kein
// Konto; die Funktion prüft selbst). Der Service-Role-Schlüssel steht dort automatisch als Umgebungsvariable
// bereit und kommt NIE ins Projekt oder in den Browser.
//
// Ablauf:
//   1. Eingaben prüfen: Code, E-Mail zweimal gleich, Passwort 10 Zeichen bis 72 Bytes, Anzeigename 1–50 Zeichen.
//   2. homebase.check_invitation(code, schlüssel): Code gültig? Zählt Versuche je IP und begrenzt Fehlversuche
//      (Migration 0012). Der Schlüssel ist ein HMAC der IP (nie die IP selbst, nicht zurückrechenbar)
//      mit dem Secret HOMEBASE_JOIN_IP_SECRET, das nur bei Supabase hinterlegt ist.
//      Erst danach wird überhaupt ein Konto angelegt.
//   3. Konto anlegen, E-Mail gilt als bestätigt (Wunsch des Nutzers; Tippfehler fängt die doppelte Eingabe ab).
//      Schon vergebene E-Mail-Adresse → zählt als Fehlversuch (gegen Ausprobieren von Adressen).
//   4. homebase.join_with_invitation(...): verbraucht die Einladung und trägt das Konto als Mitglied ein.
//      Klappt das nicht (z. B. Code gerade von jemand anderem benutzt), wird das neue Konto wieder gelöscht.
//   5. Antwort {ok: true, household_name}. Danach meldet sich der Browser ganz normal mit E-Mail und Passwort an;
//      die App legt beim ersten Login wie immer den persönlichen Haushalt an.
//
// Antworten bei Fehlern: {error: '<schlüssel>'} mit Status 400 (die App übersetzt die Schlüssel), 429 bei
// too_many_attempts, 500 bei server_error. Ob eine E-Mail-Adresse vergeben ist, erfährt nur, wer einen
// gültigen Code hat, und auch das nur begrenzt oft.
// =====================================================================================================
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';

const ALLOWED_ORIGINS = ['https://kumo5.github.io', 'http://localhost:5173', 'http://localhost:4173'];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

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

/** HMAC-SHA-256 als Hex, Schlüssel = geheimer Wert aus der Umgebung */
async function hmacHex(secret: string, text: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(text));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * IP des Aufrufers. Bevorzugt die Kopfzeilen, die die Plattform selbst setzt; bei x-forwarded-for der
 * LETZTE Eintrag (vom letzten Proxy angehängt, nicht vom Aufrufer frei wählbar). Nach dem ersten echten
 * Aufruf prüfen (Log „ip-quelle“), welche Kopfzeile Supabase liefert.
 */
function clientIp(req: Request): { ip: string; source: string } {
  const cf = req.headers.get('cf-connecting-ip');
  if (cf) return { ip: cf.trim(), source: 'cf-connecting-ip' };
  const real = req.headers.get('x-real-ip');
  if (real) return { ip: real.trim(), source: 'x-real-ip' };
  const xff = req.headers.get('x-forwarded-for');
  const last = xff?.split(',').map((s) => s.trim()).filter(Boolean).pop();
  if (last) return { ip: last, source: 'x-forwarded-for' };
  return { ip: 'unbekannt', source: 'keine' };
}

function errorStatus(error: string): number {
  return error === 'too_many_attempts' ? 429 : 400;
}

async function removeUser(admin: SupabaseClient, userId: string): Promise<void> {
  const { error } = await admin.auth.admin.deleteUser(userId);
  // Laut melden: Ein übrig gebliebenes Konto ohne Haushalt muss von Hand gelöscht werden
  if (error) console.error('KONTO NICHT ENTFERNT – bitte im Supabase-Dashboard löschen:', userId, error.message);
}

async function handle(req: Request, origin: string | null): Promise<Response> {
  // 1) Eingaben
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return reply(origin, 400, { error: 'invalid_input' });
  }
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    return reply(origin, 400, { error: 'invalid_input' });
  }
  const input = body as Record<string, unknown>;
  const code = typeof input.code === 'string' ? input.code.slice(0, 40) : '';
  const email = typeof input.email === 'string' ? input.email.trim().toLowerCase() : '';
  const emailRepeat = typeof input.email_repeat === 'string' ? input.email_repeat.trim().toLowerCase() : '';
  const password = typeof input.password === 'string' ? input.password : '';
  const displayName = typeof input.display_name === 'string' ? input.display_name.trim() : '';

  if (!code) return reply(origin, 400, { error: 'invalid_code' });
  if (!EMAIL_RE.test(email) || email.length > 254) return reply(origin, 400, { error: 'invalid_email' });
  if (email !== emailRepeat) return reply(origin, 400, { error: 'email_mismatch' });
  if (password.length < 10 || new TextEncoder().encode(password).length > 72) {
    return reply(origin, 400, { error: 'weak_password' });
  }
  if (displayName.length < 1 || displayName.length > 50) return reply(origin, 400, { error: 'invalid_name' });

  const url = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  // Eigener geheimer Schlüssel nur für die IP-Umrechnung. Er liegt ausschließlich als Secret bei Supabase
  // (Edge Functions → Secrets), nie im Code oder im Repo. Fehlt er, bricht die Funktion ab (kein Ersatzwert).
  const ipSecret = Deno.env.get('HOMEBASE_JOIN_IP_SECRET');
  if (!url || !serviceKey || !ipSecret || ipSecret.length < 32) {
    console.error('SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY oder HOMEBASE_JOIN_IP_SECRET (mind. 32 Zeichen) fehlt');
    return reply(origin, 500, { error: 'server_error' });
  }
  const admin = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    db: { schema: 'homebase' },
  });
  const { ip, source } = clientIp(req);
  console.log('ip-quelle', source);
  const key = `ip:${await hmacHex(ipSecret, ip)}`;

  // 2) Code prüfen, bevor ein Konto entsteht
  const check = await admin.rpc('check_invitation', { p_code: code, p_key: key });
  if (check.error) {
    console.error('check_invitation', check.error.message);
    return reply(origin, 500, { error: 'server_error' });
  }
  const checkError = (check.data as { error?: string } | null)?.error;
  if (checkError) return reply(origin, errorStatus(checkError), { error: checkError });

  // 3) Konto anlegen (E-Mail gilt als bestätigt)
  const created = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (created.error || !created.data.user) {
    const status = created.error?.status;
    const errCode = (created.error as { code?: string } | null)?.code;
    if (errCode === 'weak_password') return reply(origin, 400, { error: 'weak_password' });
    if (errCode === 'email_exists' || (status === 422 && /already/i.test(created.error?.message ?? ''))) {
      const noted = await admin.rpc('note_join_failure', { p_key: key });
      if (noted.error) console.error('note_join_failure', noted.error.message);
      return reply(origin, 400, { error: 'email_taken' });
    }
    console.error('createUser', created.error?.message);
    return reply(origin, 500, { error: 'server_error' });
  }
  const userId = created.data.user.id;

  // 4) Einladung einlösen; bei Misserfolg (auch bei einem Absturz) das neue Konto wieder entfernen
  try {
    const join = await admin.rpc('join_with_invitation', {
      p_code: code,
      p_user_id: userId,
      p_display_name: displayName,
      p_key: key,
    });
    const joinData = join.data as { error?: string; household_name?: string } | null;
    if (join.error || !joinData || joinData.error) {
      await removeUser(admin, userId);
      if (join.error || !joinData) {
        console.error('join_with_invitation', join.error?.message);
        return reply(origin, 500, { error: 'server_error' });
      }
      return reply(origin, errorStatus(joinData.error!), { error: joinData.error });
    }
    return reply(origin, 200, { ok: true, household_name: joinData.household_name ?? null });
  } catch (error) {
    await removeUser(admin, userId);
    throw error;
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
    console.error('homebase-join', error instanceof Error ? error.message : error);
    return reply(origin, 500, { error: 'server_error' });
  }
});
