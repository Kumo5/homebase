// =====================================================================================================
// Serverfunktion homebase-push: verschickt den täglichen Überblick, Termin-Erinnerungen, Neues aus dem Haushalt und Testmeldungen
// (Block H, Migrationen 0028 und 0029).
//
// Läuft bei Supabase (Edge Function, Deno), veröffentlicht mit verify_jwt = false: Wer fragt, prüft sie selbst.
//
// Zwei Wege hinein:
//   1) { ticket }  Der Zeitgeber der Datenbank. Er weist sich mit einer Einmal-Karte aus (64 Zeichen, 2 Minuten gültig). Die Datenbank
//                  löst sie ein (push_start) und löscht sie dabei: Ein zweites Mal, geraten oder abgelaufen geht nicht.
//   2) { action }  Die App mit der Anmeldung einer Person, geprüft beim Auth-Server (getUser): „key“ liefert den öffentlichen Schlüssel,
//                  „test“ schickt eine Testmeldung, immer nur an das Gerät dieser Anmeldung.
//
// Der geheime Push-Schlüssel liegt im Supabase-Tresor (Vault). Gibt es ihn noch nicht, erzeugt ihn diese Funktion und legt ihn dort ab.
// Er verlässt den Server nie und steht in keiner Antwort und keinem Protokoll. Der Service-Role-Schlüssel kommt wie bei den anderen
// Funktionen automatisch aus der Umgebung.
//
// Was in einer Meldung steht, liest die Datenbank ALS die jeweilige Person, mit denselben Regeln wie in der App (push_read, push_read_now). In den Protokollen
// stehen nur feste Meldungen und Nummern, nie Inhalte, Adressen oder Karten.
// =====================================================================================================
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { dayMessage, newsMessage, reminders } from './day.js';
import { createServerKeys, type Device, publicKey, type Result, send } from './webpush.ts';

const ALLOWED_ORIGINS = ['https://kumo5.github.io', 'http://localhost:5173', 'http://localhost:4173'];
const APP = 'https://kumo5.github.io/homebase/';

type Target = Device & { session: string; detailed: boolean };
type Person = { user: string; day: string; muted: string[]; devices: Target[] | null };
/** Wer eine Erinnerung (`remind`) oder Neues (`news`) bekommen könnte */
type Waiting = { user: string; remind: boolean; news: unknown[]; devices: Target[] | null };
type Start = { now: string; taken: string; days: Person[]; people: Waiting[] };
type Key = { event_id: string; starts_at: string };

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

/** Datenbankfunktion aufrufen; im Protokoll nur Name und Fehlernummer */
async function call<T>(admin: SupabaseClient, name: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await admin.rpc(name, args);
  if (error) {
    console.error(name, error.code);
    throw new Error(error.code === '42501' ? 'not_allowed' : 'server_error');
  }
  return data as T;
}

async function serverKeys(admin: SupabaseClient): Promise<string> {
  return (await call<string | null>(admin, 'push_keys')) ?? (await call<string>(admin, 'push_keys_create', { p_keys: await createServerKeys() }));
}

/** Format „Declarative Web Push“: Apple zeigt es auch ohne die App an, überall sonst liest es der Service Worker. Gleicher `tag` = ersetzt die vorige */
const payload = (title: string, body: string, page: string, tag: string) =>
  JSON.stringify({ web_push: 8030, notification: { title, body, tag, lang: 'de', navigate: `${APP}#${page}` } });

function noteRefused(results: Result[]): void {
  const refused = results.filter((r) => r.state === 'refused').map((r) => r.status);
  if (refused.length) console.error('Zustelldienst lehnt ab', refused.join());
}

/** Noch einmal versuchen nur, wenn niemand etwas bekommen hat: Sonst käme es auf anderen Geräten doppelt */
const nobodyGotIt = (results: Result[]) => results.some((r) => r.state === 'later') && !results.some((r) => r.state === 'sent');

/** Erinnerungen und Neues für eine Person an alle ihre Geräte; liefert, wie viele Meldungen angekommen sind */
async function sendNow(admin: SupabaseClient, person: Waiting, { now, taken }: Start, keys: string): Promise<number> {
  const devices = person.devices ?? [];
  const release = (news: boolean, remind: boolean) => call(admin, 'push_release', { p_user: person.user, p_taken: taken, p_news: news, p_reminders: remind });
  if (!devices.length) return 0;
  const results: Result[] = [];
  const gone = new Set<string>();
  /** Eine Meldung an alle Geräte, je Gerät kurz oder ausführlich; true = bei niemandem angekommen, später noch einmal */
  const toAll = async (message: (detailed: boolean) => { title: string; body: string; page: string; tag: string } | null, ttl?: number): Promise<boolean> => {
    const sent = await Promise.all(
      devices.flatMap((device) => {
        const m = message(device.detailed);
        return m ? [send(device, payload(m.title, m.body, m.page, m.tag), keys, APP, fetch, ttl).then((r) => ({ ...r, endpoint: device.endpoint }))] : [];
      }),
    );
    for (const r of sent) if (r.state === 'gone') gone.add(r.endpoint);
    results.push(...sent);
    return nobodyGotIt(sent);
  };
  // Was noch nicht erledigt ist, gibt ein Fehler wieder frei
  let newsOpen = person.news.length > 0;
  let remindOpen = false;
  try {
    const rows = await call<Parameters<typeof newsMessage>[0] | null>(admin, 'push_read_now', { p_session: devices[0]!.session, p_now: now, p_news: person.news });
    if (rows && person.remind) {
      const due = reminders(rows, person.user, now, false);
      const mine = due.length
        ? await call<Key[]>(admin, 'push_claim', { p_user: person.user, p_taken: taken, p_items: due.map(({ event_id, starts_at }) => ({ event_id, starts_at })) })
        : [];
      remindOpen = mine.length > 0;
      const both = { short: due, detailed: reminders(rows, person.user, now, true) };
      const failed = await Promise.all(
        due.flatMap((r, i) => (mine.some((m) => m.event_id === r.event_id && m.starts_at === r.starts_at) ? [toAll((detailed) => both[detailed ? 'detailed' : 'short'][i]!, r.ttl)] : [])),
      );
      // Freigeben nur, wenn gar keine ankam: Sonst kämen die anderen doppelt
      remindOpen = failed.length > 0 && failed.every(Boolean);
    }
    if (rows && newsOpen) {
      newsOpen = await toAll((detailed) => {
        const message = newsMessage(rows, detailed);
        return message && { ...message, tag: `neu-${taken}` };
      });
    }
  } catch (error) {
    console.error('Erinnerung und Neues', error instanceof Error ? error.name : 'unbekannt');
  }
  noteRefused(results);
  if (newsOpen || remindOpen) await release(newsOpen, remindOpen);
  if (gone.size) await call(admin, 'push_finish', { p_user: person.user, p_day: '2000-01-01', p_gone: [...gone], p_retry: false });
  return results.filter((r) => r.state === 'sent').length;
}

/** Überblick für eine Person an alle ihre Geräte; liefert, wie viele ihn bekommen haben */
async function sendDay(admin: SupabaseClient, person: Person, keys: string): Promise<number> {
  const devices = person.devices ?? [];
  let results: Result[] = [];
  let failed = false;
  try {
    const rows = devices.length ? await call<Parameters<typeof dayMessage>[0] | null>(admin, 'push_read', { p_session: devices[0]!.session, p_day: person.day }) : null;
    results = await Promise.all(
      devices.map((device): Promise<Result> | Result => {
        const message = rows && dayMessage(rows, person.user, person.day, person.muted, device.detailed);
        return message ? send(device, payload(message.title, message.body, '/heute', `tag-${person.day}`), keys, APP) : { state: 'sent', status: 0 };
      }),
    );
  } catch (error) {
    console.error('Überblick', error instanceof Error ? error.name : 'unbekannt');
    failed = true;
  }
  noteRefused(results);
  const retry = failed || nobodyGotIt(results);
  const gone = devices.filter((_, i) => results[i]?.state === 'gone').map((d) => d.endpoint);
  if (retry || gone.length) await call(admin, 'push_finish', { p_user: person.user, p_day: person.day, p_gone: gone, p_retry: retry });
  return results.filter((r) => r.state === 'sent' && r.status).length;
}

async function handle(req: Request, origin: string | null): Promise<Response> {
  const url = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !serviceKey) {
    console.error('SUPABASE_URL oder SUPABASE_SERVICE_ROLE_KEY fehlt');
    return reply(origin, 500, { error: 'server_error' });
  }
  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false }, db: { schema: 'homebase' } });
  const body = (await req.json().catch(() => null)) as { ticket?: unknown; action?: unknown } | null;

  // 1) Zeitgeber
  if (body?.ticket !== undefined) {
    if (typeof body.ticket !== 'string' || !/^[0-9a-f]{64}$/.test(body.ticket)) return reply(origin, 403, { error: 'not_allowed' });
    const start = await call<Start>(admin, 'push_start', { p_ticket: body.ticket });
    const { days, people } = start;
    if (!days.length && !people.length) return reply(origin, 200, { people: 0, sent: 0 });
    let keys: string;
    try {
      keys = await serverKeys(admin);
    } catch (error) {
      for (const p of days) await call(admin, 'push_finish', { p_user: p.user, p_day: p.day, p_gone: [], p_retry: true });
      for (const p of people) await call(admin, 'push_release', { p_user: p.user, p_taken: start.taken, p_news: true, p_reminders: false });
      throw error;
    }
    const sent = await Promise.allSettled([...days.map((person) => sendDay(admin, person, keys)), ...people.map((person) => sendNow(admin, person, start, keys))]);
    return reply(origin, 200, { people: days.length + people.length, sent: sent.reduce((sum, s) => sum + (s.status === 'fulfilled' ? s.value : 0), 0) });
  }

  // 2) App
  const token = /^Bearer (.+)$/i.exec(req.headers.get('authorization') ?? '')?.[1];
  if (!token) return reply(origin, 401, { error: 'not_signed_in' });
  const who = await admin.auth.getUser(token);
  if (who.error || !who.data.user) {
    // Status 0 = Auth-Server nicht erreichbar: kein Grund, jemanden als abgemeldet zu behandeln
    if (who.error && (!who.error.status || who.error.status === 429 || who.error.status >= 500)) {
      console.error('getUser', who.error.status);
      return reply(origin, 500, { error: 'server_error' });
    }
    return reply(origin, 401, { error: 'not_signed_in' });
  }
  if (body?.action === 'key') return reply(origin, 200, { key: publicKey(await serverKeys(admin)) });
  if (body?.action !== 'test') return reply(origin, 400, { error: 'invalid_action' });

  // Erst lesen, NACHDEM der Auth-Server das Token geprüft hat. Den zweiten Faktor prüft push_test in der Datenbank
  const part = token.split('.')[1]!.replace(/-/g, '+').replace(/_/g, '/');
  const session = (JSON.parse(atob(part)) as { session_id?: unknown }).session_id;
  const device = typeof session === 'string' ? await call<(Target & { user: string }) | null>(admin, 'push_test', { p_session: session }) : null;
  if (!device) return reply(origin, 409, { error: 'not_ready' });
  const result = await send(device, payload('Testmeldung', 'Meldungen kommen auf diesem Gerät an.', '/', 'test'), await serverKeys(admin), APP);
  if (result.state === 'gone') await call(admin, 'push_finish', { p_user: device.user, p_day: '2000-01-01', p_gone: [device.endpoint], p_retry: false });
  if (result.state === 'sent') return reply(origin, 200, { sent: true });
  console.error('Testmeldung', result.status);
  return reply(origin, 502, { error: result.state === 'gone' ? 'device_gone' : 'not_delivered' });
}

Deno.serve(async (req) => {
  const origin = req.headers.get('origin');
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders(origin) });
  if (req.method !== 'POST') return reply(origin, 405, { error: 'method_not_allowed' });
  if (origin && !ALLOWED_ORIGINS.includes(origin)) return reply(origin, 403, { error: 'origin_not_allowed' });
  try {
    return await handle(req, origin);
  } catch (error) {
    if (error instanceof Error && error.message === 'not_allowed') return reply(origin, 403, { error: 'not_allowed' });
    console.error('homebase-push', error instanceof Error ? error.name : 'unbekannt');
    return reply(origin, 500, { error: 'server_error' });
  }
});
