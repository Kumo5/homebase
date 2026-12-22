import { createClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { ownAccessToken } from './session';
import { createSupabaseTransport } from './supabaseTransport';

/**
 * Prüft die Anfragen, die wirklich an Supabase gehen würden (ohne Netz: fetch ist nachgebaut).
 * Wichtig beim Blättern: Postgres-Zeitstempel enthalten „:“ und „+“, das muss im or-Filter
 * in Anführungszeichen stehen und das „+“ in der Adresse kodiert sein.
 */
function recordingTransport(accessToken = async () => 'token-a') {
  const urls: string[] = [];
  const bodies: string[] = [];
  const tokens: (string | null)[] = [];
  const client = createClient('https://beispiel.supabase.co', 'sb_publishable_test', {
    db: { schema: 'homebase' },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: {
      fetch: async (input: RequestInfo | URL, init?: RequestInit) => {
        urls.push(String(input));
        tokens.push(new Headers(init?.headers).get('authorization'));
        bodies.push(typeof init?.body === 'string' ? init.body : '');
        return new Response('[]', { status: 200, headers: { 'content-type': 'application/json' } });
      },
    },
  });
  return { transport: createSupabaseTransport(client as never, accessToken), urls, bodies, tokens };
}

describe('Supabase-Transport', () => {
  it('blättert mit (server_updated_at, id) und setzt den Zeitstempel in Anführungszeichen', async () => {
    const { transport, urls } = recordingTransport();
    await transport.fetchChanges('items', {
      since: null,
      after: { ts: '2026-12-12T23:01:14.312878+00:00', id: 'abc' },
      limit: 500,
      householdId: 'h1',
    });
    const url = new URL(urls[0]!);
    expect(url.pathname).toBe('/rest/v1/items');
    expect(url.search).toContain('%2B00'); // „+“ ist kodiert, wird also nicht zum Leerzeichen
    expect(url.searchParams.get('or')).toBe(
      '(server_updated_at.gt."2026-12-12T23:01:14.312878+00:00",and(server_updated_at.eq."2026-12-12T23:01:14.312878+00:00",id.gt.abc))',
    );
    expect(url.searchParams.get('household_id')).toBe('eq.h1');
    expect(url.searchParams.get('order')).toBe('server_updated_at.asc,id.asc');
    expect(url.searchParams.get('limit')).toBe('500');
  });

  it('erste Seite: nur „neuer als“, ohne or-Filter', async () => {
    const { transport, urls } = recordingTransport();
    await transport.fetchChanges('profiles', { since: '2026-12-12T22:59:14.312Z', after: null, limit: 500 });
    const url = new URL(urls[0]!);
    expect(url.searchParams.get('server_updated_at')).toBe('gt.2026-12-12T22:59:14.312Z');
    expect(url.searchParams.has('or')).toBe(false);
    expect(url.searchParams.has('household_id')).toBe(false);
  });

  it('jede Anfrage läuft mit dem Zugang des eigenen Kontos; ist ein anderes angemeldet, geht nichts raus', async () => {
    let current = 'konto-a';
    const { transport, urls, tokens } = recordingTransport(() =>
      ownAccessToken('konto-a', async () => ({ access_token: `token-${current}`, user: { id: current } })),
    );
    await transport.upsert('tasks', [{ id: 'x', updated_at: 'u' }]);
    await transport.fetchChanges('tasks', { since: null, after: null, limit: 5 });
    await transport.fetchRows('tasks', ['x']);
    expect(tokens).toEqual(['Bearer token-konto-a', 'Bearer token-konto-a', 'Bearer token-konto-a']);

    current = 'konto-b'; // Kontowechsel in einem anderen Tab, mitten im Lauf
    await expect(transport.upsert('tasks', [{ id: 'y', updated_at: 'u' }])).rejects.toMatchObject({ kind: 'auth' });
    await expect(transport.fetchRows('tasks', ['x'])).rejects.toMatchObject({ kind: 'auth' });
    await expect(transport.fetchChanges('tasks', { since: null, after: null, limit: 5 })).rejects.toMatchObject({ kind: 'auth' });
    expect(urls).toHaveLength(3);
  });

  it('Upsert: onConflict id, Rückgabe nur id und Zeitstempel, sendet genau die übergebenen Spalten', async () => {
    const { transport, urls, bodies } = recordingTransport();
    await transport.upsert('items', [{ id: 'x', updated_at: '2026-01-01T00:00:00.000Z', name: 'Milch' }]);
    const url = new URL(urls[0]!);
    expect(url.searchParams.get('on_conflict')).toBe('id');
    expect(url.searchParams.get('select')).toBe('id,updated_at,server_updated_at');
    // created_by entfernt schon toUploadPayload (engine.test.ts); der Transport fügt nichts hinzu
    expect(JSON.parse(bodies[0]!)).toEqual([{ id: 'x', updated_at: '2026-01-01T00:00:00.000Z', name: 'Milch' }]);
  });
});
