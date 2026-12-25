import { createClient } from '@supabase/supabase-js';
import { beforeEach, expect, it, vi } from 'vitest';
import { refreshSession } from './auth';

/** Mit der echten Bibliothek: Eine auf dem Server beendete Sitzung muss sofort als abgemeldet gelten. */
const holder = vi.hoisted(() => ({ client: null as unknown }));
vi.mock('@/shared/supabase/client', () => ({ AUTH_STORAGE_KEY: 'homebase.auth', getSupabase: () => holder.client }));

const part = (o: object) => btoa(JSON.stringify(o)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
const exp = Math.floor(Date.now() / 1000) + 3600;
const access_token = `${part({ alg: 'HS256', typ: 'JWT' })}.${part({ sub: 'u1', exp, aal: 'aal1' })}.c2ln`;
const session = { access_token, refresh_token: 'r1', token_type: 'bearer', expires_in: 3600, expires_at: exp, user: { id: 'u1' } };

function setup(answer: (path: string) => [number, object]) {
  const store = new Map([['homebase.auth', JSON.stringify(session)]]);
  const paths: string[] = [];
  const client = createClient('http://localhost:1', 'sb_publishable_test', {
    auth: {
      storageKey: 'homebase.auth',
      autoRefreshToken: false,
      storage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => void store.set(k, v), removeItem: (k) => void store.delete(k) },
    },
    global: {
      fetch: async (input) => {
        const path = new URL(String(input)).pathname;
        paths.push(path);
        const [status, body] = answer(path);
        return new Response(JSON.stringify(body), { status, headers: { 'x-supabase-api-version': '2024-01-01' } });
      },
    },
  });
  holder.client = client;
  const events: string[] = [];
  client.auth.onAuthStateChange((event) => void events.push(event));
  return { store, paths, events };
}

beforeEach(() => vi.spyOn(console, 'error').mockImplementation(() => undefined));

it('Sitzung auf dem Server beendet: sofort abgemeldet, obwohl der Zugang noch gälte', async () => {
  const { store, events } = setup((path) =>
    path.endsWith('/user') ? [403, { code: 'session_not_found', message: 'x' }] : [400, { code: 'refresh_token_not_found', message: 'x' }],
  );
  await refreshSession();
  expect(events).toContain('SIGNED_OUT');
  expect(store.has('homebase.auth')).toBe(false);
});

it('Sitzung lebt noch: erneuert. Serverstörung: bleibt gespeichert', async () => {
  const ok = setup((path) => [200, path.endsWith('/user') ? { id: 'u1' } : { ...session, refresh_token: 'r2' }]);
  await refreshSession();
  expect(ok.store.get('homebase.auth')).toContain('r2');

  const down = setup(() => [403, { code: 'unexpected_failure', message: 'x' }]);
  await refreshSession();
  expect(down.store.has('homebase.auth')).toBe(true);
  expect(down.events).not.toContain('SIGNED_OUT');
});
