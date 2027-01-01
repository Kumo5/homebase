// =====================================================================================================
// Serverfunktion homebase-clean-files: löscht Fotos und Aufnahmen, die seit 90 Tagen niemand mehr braucht (Migration 0030).
//
// Läuft bei Supabase (Edge Function, Deno), veröffentlicht mit verify_jwt = false. Hinein kommt nur der Zeitgeber der Datenbank mit einer
// Einmal-Karte (64 Zeichen, 2 Minuten gültig). Die Datenbank löst sie ein und löscht sie dabei: Ein zweites Mal, geraten oder abgelaufen
// geht nicht. Die App ruft diese Funktion nie auf, deshalb gibt es keine Freigabe für Browser (CORS).
//
// Welche Dateien weg dürfen, entscheidet allein die Datenbank (clean_files_begin). Aus der Anfrage kommt nur die Karte, nie ein Dateiname.
// Klappt das Löschen nicht, steht die Datei weiter auf der Merkliste und ist beim nächsten wöchentlichen Lauf wieder dran.
// In Antwort und Protokoll stehen nur Anzahl und Fehlernummern, nie Dateinamen. Der Service-Role-Schlüssel kommt aus der Umgebung.
// =====================================================================================================
import { createClient } from 'npm:@supabase/supabase-js@2';

const reply = (status: number, body: Record<string, unknown>) => Response.json(body, { status });

async function handle(req: Request): Promise<Response> {
  const body = (await req.json().catch(() => null)) as { ticket?: unknown } | null;
  const ticket = typeof body?.ticket === 'string' ? body.ticket : '';
  if (!/^[0-9a-f]{64}$/.test(ticket)) return reply(403, { error: 'not_allowed' });

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
    db: { schema: 'homebase' },
  });
  const due = await admin.rpc('clean_files_begin', { p_ticket: ticket });
  if (due.error) {
    if (due.error.code === '42501') return reply(403, { error: 'not_allowed' });
    console.error('clean_files_begin', due.error.code);
    return reply(500, { error: 'server_error' });
  }

  const names = due.data as string[];
  let removed = 0;
  if (names.length > 0) {
    const { data, error } = await admin.storage.from('homebase-files').remove(names);
    if (error) {
      console.error('Dateien löschen', error.name);
      return reply(500, { error: 'incomplete' });
    }
    removed = data.length;
    if (removed < names.length) console.error('Nicht gelöscht', names.length - removed);
  }
  return reply(200, { removed });
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return reply(405, { error: 'method_not_allowed' });
  try {
    return await handle(req);
  } catch (error) {
    console.error('homebase-clean-files', error instanceof Error ? error.name : 'unbekannt');
    return reply(500, { error: 'server_error' });
  }
});
