import { getSupabase } from '@/shared/supabase/client';
import { classifyError } from './supabaseTransport';
import { TransportError } from './types';

/**
 * Ruft eine geprüfte Datenbank-Funktion auf (Schema homebase, z. B. create_household). Nur online.
 * Für alles, was Rechte verändert (Haushalte, später Einladungen und Rollen): Die Funktion prüft selbst,
 * wer was darf. Fehler kommen als TransportError; `code` ist dann der kurze Schlüssel aus der Funktion
 * (z. B. 'not_owner'), sonst der Postgres-/PostgREST-Code.
 */
export async function callRpc<T = unknown>(name: string, args: Record<string, unknown>): Promise<T> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new TransportError('offline', 'offline', { status: 0 });
  }
  let response;
  try {
    response = await getSupabase().rpc(name, args);
  } catch (error) {
    throw new TransportError('offline', error instanceof Error ? error.message : String(error), { cause: error });
  }
  const { data, error, status } = response;
  if (error) {
    const key = /^[a-z_]+$/.test(error.message) ? error.message : error.code;
    throw new TransportError(classifyError(status, error.code, error.message), error.message, {
      code: key,
      status,
      cause: error,
    });
  }
  return data as T;
}
