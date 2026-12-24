import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { AppError } from '@/shared/errors/errors';

/**
 * Der EINZIGE Ort, an dem der Supabase-Client entsteht (docs/ARCHITEKTUR.md).
 * Nur shared/auth und shared/sync benutzen ihn – die Oberfläche spricht nie direkt mit Supabase.
 * Im Frontend stehen nur die Projekt-URL und der öffentliche (publishable) Schlüssel.
 */

/** Unter diesem Namen speichert supabase-js die Sitzung im localStorage. */
export const AUTH_STORAGE_KEY = 'homebase.auth';

export function isSupabaseConfigured(): boolean {
  return Boolean(import.meta.env.VITE_SUPABASE_URL && import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY);
}

let client: SupabaseClient | null = null;

export function getSupabase(): SupabaseClient {
  if (client) return client;
  const url = import.meta.env.VITE_SUPABASE_URL;
  const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) throw new AppError('error.notConfigured');

  client = createClient(url, key, {
    db: { schema: 'homebase' },
    auth: {
      // PKCE: der Bestätigungslink kommt mit ?code=… zurück, das verträgt sich mit den #-Adressen
      flowType: 'pkce',
      storageKey: AUTH_STORAGE_KEY,
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  }) as unknown as SupabaseClient;
  return client;
}

/**
 * Kurzlebiger zweiter Client, der nichts speichert und die Sitzung dieses Geräts nicht berührt (z. B. um das bisherige
 * Passwort zu prüfen). Eigener Speichername, damit sich die beiden nicht in die Quere kommen.
 */
export function createTemporaryClient(): SupabaseClient {
  const url = import.meta.env.VITE_SUPABASE_URL;
  const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) throw new AppError('error.notConfigured');
  return createClient(url, key, {
    auth: { storageKey: `${AUTH_STORAGE_KEY}.kurz`, persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  }) as unknown as SupabaseClient;
}
